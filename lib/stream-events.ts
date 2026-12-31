import "server-only";
import { and, eq, isNull, or, sql } from "drizzle-orm";

import { createNotificationOnce } from "@/lib/notify";
import { db } from "@/lib/db";
import { guests, meetingParticipants, meetings, recordings, users, workspaceMembers, workspaces } from "@/lib/db/schema";
import { shouldSendMeetingEmails } from "@/lib/email/preferences";
import { sendTransactionalEmail } from "@/lib/email/resend";
import { noteJoined, noteLeft, noteSessionEnded, noteSessionStarted } from "@/lib/meeting-limits";
import { addFile, enforceTake, stopRecordingIn, takeFailed, takeStarted, takeStopped, type StreamFile } from "@/lib/recordings";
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

/** When it happened at Stream, not when it reached us: deliveries can be late and out of order. */
function eventTime(event: StreamEvent): Date {
  const d = event.created_at ? new Date(event.created_at) : new Date();
  return Number.isNaN(d.getTime()) ? new Date() : d;
}

const text = (v: unknown): string | null => (typeof v === "string" && v ? v : null);

export async function handleStreamEvent(event: StreamEvent): Promise<void> {
  switch (event.type) {
    // The first participant actually joined: the meeting's start, and the
    // start of the clock on its maximum length (lib/meeting-limits.ts).
    case "call.session_started": {
      const callId = callIdFromEvent(event);
      if (!callId) return;
      await noteSessionStarted(callId, text(event.session_id), eventTime(event));
      return;
    }

    // Either event can mean "over" depending on how the call ended; each is
    // idempotent, so neither overwrites the other. Stream doesn't say whether
    // a recording ends with its call, so it is stopped explicitly.
    case "call.ended":
    case "call.session_ended": {
      const callId = callIdFromEvent(event);
      if (!callId) return;
      const over = await noteSessionEnded(callId, event.type === "call.session_ended" ? text(event.session_id) : null, eventTime(event));
      if (over) await stopRecordingIn(callId, "meeting_ended").catch((e) => console.error("stopping the recording of an ended call failed", callId, e)); // the scheduled check retries
      return;
    }

    // Recordings: every event names its take by egress_id (lib/recordings.ts).
    case "call.recording_started":
    case "call.recording_stopped":
    case "call.recording_failed": {
      const meeting = await mirroredMeeting(callIdFromEvent(event));
      const egressId = text(event.egress_id);
      if (!meeting || !egressId) return;
      if (event.type === "call.recording_started") return takeStarted(meeting, egressId, eventTime(event));
      if (event.type === "call.recording_failed") return takeFailed(meeting, egressId, eventTime(event));
      const ready = await takeStopped(meeting, egressId, eventTime(event));
      if (ready) await notifyRecordingReady(ready);
      return;
    }

    case "call.recording_ready": {
      const meeting = await mirroredMeeting(callIdFromEvent(event));
      const file = event.call_recording as StreamFile | undefined;
      if (!meeting || !file?.session_id || !file.filename) return;
      const take = await addFile(meeting, file, text(event.egress_id) ?? undefined);
      // Notified on every pass, not just the first: a retry has to reach whoever
      // the failed attempt didn't. Dedupe keys per take and person stop repeats.
      if (take) await notifyRecordingReady(take.id);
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
      await noteJoined(meeting, streamUserId, text(event.participant?.user_session_id));
      await enforceTake(meeting.id);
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
      await noteLeft(callId, streamUserId, text(event.participant?.user_session_id));
      await enforceTake(callId);
      return;
    }

    default:
      return; // other event types aren't relevant to continuity
  }
}

/**
 * Recipients are "who's authorized to see this meeting" -- workspace members
 * for a workspace meeting, the creator for a personal one. Links point at the
 * meeting's record page, never at a raw recording URL.
 */
export async function notifyRecordingReady(recordingId: string) {
  const [row] = await db.select({ meeting: meetings }).from(recordings).innerJoin(meetings, eq(meetings.id, recordings.meetingId)).where(eq(recordings.id, recordingId));
  if (!row) return;
  const { meeting } = row;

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
    const dedupeKey = `recording:${recordingId}:${userId}`;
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
