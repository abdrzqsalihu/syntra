import "server-only";
import { and, desc, eq, isNull, or, sql } from "drizzle-orm";

import { createNotificationOnce } from "@/lib/notify";
import { db } from "@/lib/db";
import { guests, meetingParticipants, meetings, recordings, users, workspaceMembers, workspaces } from "@/lib/db/schema";
import { shouldSendMeetingEmails } from "@/lib/email/preferences";
import { sendTransactionalEmail } from "@/lib/email/resend";
import { callIdFromCid } from "@/lib/stream-webhook";

/**
 * Keeps `meetings`/`meeting_participants`/`recordings` in sync with Stream.
 * Stream stays the only source of truth for live access (lib/meetingAccess.ts);
 * this mirrors what already happened, for history.
 *
 * Called through the webhook inbox (lib/webhook-inbox.ts): every branch is
 * idempotent, because a failed event is re-run from the start. A thrown error
 * means "retry me"; an event that can never apply (a call with no mirrored
 * meeting) returns quietly instead.
 */

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type StreamEvent = Record<string, any>;

function callIdFromEvent(event: StreamEvent): string | undefined {
  // call_cid is present on every call/session event Stream sends; a nested
  // event.call?.id is not guaranteed by every event shape.
  if (typeof event.call_cid === "string") return callIdFromCid(event.call_cid);
  return event.call?.id as string | undefined;
}

async function mirroredMeeting(callId: string | undefined) {
  if (!callId) return null;
  const [meeting] = await db.select().from(meetings).where(eq(meetings.id, callId));
  return meeting ?? null;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * A Stream user id is either a Clerk user id (a signed-in member) or a
 * guests.id (an account-free guest, see lib/guestSession.ts). Anything else
 * is unknown to Syntra and not recorded.
 */
async function identityOf(streamUserId: string): Promise<{ userId: string } | { guestId: string } | null> {
  const [user] = await db.select({ id: users.id }).from(users).where(eq(users.id, streamUserId));
  if (user) return { userId: user.id };
  if (UUID.test(streamUserId)) {
    const [guest] = await db.select({ id: guests.id }).from(guests).where(eq(guests.id, streamUserId));
    if (guest) return { guestId: guest.id };
  }
  return null;
}

export async function handleStreamEvent(event: StreamEvent): Promise<void> {
  switch (event.type) {
    // The first participant actually joined -- the one place startedAt is set.
    case "call.session_started": {
      const callId = callIdFromEvent(event);
      if (!callId) return;
      await db.update(meetings).set({ startedAt: new Date() }).where(and(eq(meetings.id, callId), isNull(meetings.startedAt)));
      return;
    }

    // Either event can mean "over" depending on how the call ended; each is
    // idempotent via isNull(endedAt), so neither overwrites the other.
    case "call.ended":
    case "call.session_ended": {
      const callId = callIdFromEvent(event);
      if (!callId) return;
      await db.update(meetings).set({ endedAt: new Date() }).where(and(eq(meetings.id, callId), isNull(meetings.endedAt)));
      return;
    }

    // Recording began: a placeholder keyed by egress_id until ready/failed
    // promotes or replaces it (recording_ready reports session_id instead).
    case "call.recording_started": {
      const meeting = await mirroredMeeting(callIdFromEvent(event));
      const egressId = event.egress_id as string | undefined;
      if (!meeting || !egressId) return;
      await db.insert(recordings).values({ meetingId: meeting.id, streamRecordingId: egressId, status: "processing" }).onConflictDoNothing();
      return;
    }

    case "call.recording_failed": {
      const meeting = await mirroredMeeting(callIdFromEvent(event));
      const egressId = event.egress_id as string | undefined;
      if (!meeting || !egressId) return;
      const updated = await db
        .update(recordings)
        .set({ status: "failed" })
        .where(and(eq(recordings.streamRecordingId, egressId), eq(recordings.status, "processing")))
        .returning({ id: recordings.id });
      if (updated.length === 0) {
        // No "started" row (missed or delayed): still record the failure.
        await db.insert(recordings).values({ meetingId: meeting.id, streamRecordingId: egressId, status: "failed" }).onConflictDoNothing();
      }
      return;
    }

    case "call.recording_ready": {
      const meeting = await mirroredMeeting(callIdFromEvent(event));
      const streamRecordingId = event.call_recording?.session_id as string | undefined;
      if (!meeting || !streamRecordingId) return;
      // Stored only as a "this recording exists and was playable" marker.
      // Playback always asks Stream for a fresh URL (lib/recording-access.ts).
      const url = (event.call_recording?.url as string | undefined) ?? null;
      const durationS = durationOf(event.call_recording);

      const [existing] = await db
        .select({ id: recordings.id, status: recordings.status })
        .from(recordings)
        .where(eq(recordings.streamRecordingId, streamRecordingId));
      const alreadyReady = existing?.status === "ready";

      if (existing) {
        await db.update(recordings).set({ url, durationS, status: "ready", readyAt: new Date() }).where(eq(recordings.id, existing.id));
      } else {
        // Promote the latest still-processing placeholder for this meeting
        // instead of leaving it stuck beside a second, separate row.
        const [placeholder] = await db
          .select({ id: recordings.id })
          .from(recordings)
          .where(and(eq(recordings.meetingId, meeting.id), eq(recordings.status, "processing")))
          .orderBy(desc(recordings.createdAt))
          .limit(1);
        if (placeholder) {
          await db
            .update(recordings)
            .set({ streamRecordingId, url, durationS, status: "ready", readyAt: new Date() })
            .where(eq(recordings.id, placeholder.id));
        } else {
          await db
            .insert(recordings)
            .values({ meetingId: meeting.id, streamRecordingId, url, durationS, status: "ready", readyAt: new Date() })
            .onConflictDoUpdate({ target: recordings.streamRecordingId, set: { url, durationS, status: "ready", readyAt: new Date() } });
        }
      }

      // Per-recipient dedupe keys make this safe to re-run on a retry.
      if (!alreadyReady) await notifyRecordingReady(meeting.id, streamRecordingId);
      return;
    }

    // One row per person per meeting (unique indexes, migration 0005): a
    // rejoin reopens the existing row instead of stacking a duplicate.
    case "call.session_participant_joined": {
      const meeting = await mirroredMeeting(callIdFromEvent(event));
      const streamUserId = event.participant?.user?.id as string | undefined;
      if (!meeting || !streamUserId) return;
      const who = await identityOf(streamUserId);
      if (!who) return;
      const joinedAt = event.participant?.joined_at ? new Date(event.participant.joined_at) : new Date();

      if ("userId" in who) {
        await db
          .insert(meetingParticipants)
          .values({ meetingId: meeting.id, userId: who.userId, role: meeting.createdBy === who.userId ? "host" : "participant", joinedAt })
          .onConflictDoUpdate({
            target: [meetingParticipants.meetingId, meetingParticipants.userId],
            targetWhere: sql`${meetingParticipants.userId} IS NOT NULL`,
            set: { leftAt: null },
          });
      } else {
        await db
          .insert(meetingParticipants)
          .values({ meetingId: meeting.id, guestId: who.guestId, role: "participant", joinedAt })
          .onConflictDoUpdate({
            target: [meetingParticipants.meetingId, meetingParticipants.guestId],
            targetWhere: sql`${meetingParticipants.guestId} IS NOT NULL`,
            set: { leftAt: null },
          });
      }
      return;
    }

    case "call.session_participant_left": {
      const callId = callIdFromEvent(event);
      const streamUserId = event.participant?.user?.id as string | undefined;
      if (!callId || !streamUserId) return;
      const matches = UUID.test(streamUserId)
        ? or(eq(meetingParticipants.userId, streamUserId), eq(meetingParticipants.guestId, streamUserId))
        : eq(meetingParticipants.userId, streamUserId);
      await db
        .update(meetingParticipants)
        .set({ leftAt: new Date() })
        .where(and(eq(meetingParticipants.meetingId, callId), matches, isNull(meetingParticipants.leftAt)));
      return;
    }

    default:
      return; // other event types aren't relevant to continuity
  }
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function durationOf(rec: any): number | null {
  const start = rec?.start_time ? Date.parse(rec.start_time) : NaN;
  const end = rec?.end_time ? Date.parse(rec.end_time) : NaN;
  return Number.isFinite(start) && Number.isFinite(end) && end > start ? Math.round((end - start) / 1000) : null;
}

/**
 * Recipients are "who's authorized to see this meeting" -- workspace members
 * for a workspace meeting, the creator for a personal one. Links point at the
 * meeting's record page, never at a raw recording URL.
 */
async function notifyRecordingReady(meetingId: string, streamRecordingId: string) {
  const [meeting] = await db.select().from(meetings).where(eq(meetings.id, meetingId));
  if (!meeting) return;

  let wsName: string | null = null;
  let recipientIds: string[];
  if (meeting.workspaceId) {
    // A soft-deleted workspace has no accessible membership (ADR-11).
    const [workspace] = await db
      .select({ name: workspaces.name })
      .from(workspaces)
      .where(and(eq(workspaces.id, meeting.workspaceId), isNull(workspaces.deletedAt)));
    if (!workspace) return;
    wsName = workspace.name;
    recipientIds = (
      await db.select({ userId: workspaceMembers.userId }).from(workspaceMembers).where(eq(workspaceMembers.workspaceId, meeting.workspaceId))
    ).map((r) => r.userId);
  } else {
    recipientIds = [meeting.createdBy];
  }

  const meetingLink = `${process.env.NEXT_PUBLIC_BASE_URL}/meetings/${meeting.id}`;
  const payload = { meetingTitle: meeting.title, workspaceName: wsName, meetingUrl: meetingLink, meetingId: meeting.id };

  for (const userId of recipientIds) {
    const dedupeKey = `recording:${streamRecordingId}:${userId}`;
    // One recipient's failure must not stop the rest being notified.
    try {
      await createNotificationOnce(userId, "recording_ready", payload, dedupeKey);
      if (await shouldSendMeetingEmails(userId)) {
        const [recipient] = await db.select({ email: users.email }).from(users).where(eq(users.id, userId));
        if (recipient?.email) await sendTransactionalEmail({ dedupeKey, toEmail: recipient.email, type: "recording_ready", payload });
      }
    } catch (e) {
      console.error("recording-ready notification failed", userId, e);
    }
  }
}
