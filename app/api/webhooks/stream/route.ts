import "server-only";
import { NextRequest, NextResponse } from "next/server";
import { and, eq, isNull } from "drizzle-orm";

import { createNotificationOnce } from "@/actions/notifications.actions";
import { db } from "@/lib/db";
import { meetingParticipants, meetings, processedWebhookEvents, recordings, users, workspaceMembers, workspaces } from "@/lib/db/schema";
import { shouldSendMeetingEmails } from "@/lib/email/preferences";
import { sendTransactionalEmail } from "@/lib/email/resend";
import { callIdFromCid, verifyStreamSignature } from "@/lib/stream-webhook";

/**
 * Keeps `meetings`/`meeting_participants`/`recordings` in sync with Stream.
 * Stream stays the only source of truth for live access (lib/meetingAccess.ts
 * is untouched); this just mirrors what already happened, for history.
 */
export async function POST(req: NextRequest) {
  const rawBody = await req.text();
  const secret = process.env.STREAM_SECRET_KEY;
  if (!secret) throw new Error("STREAM_SECRET_KEY is not configured");

  if (!verifyStreamSignature(rawBody, req.headers.get("x-signature"), secret)) {
    return NextResponse.json({ error: "invalid signature" }, { status: 401 });
  }

  const webhookId = req.headers.get("x-webhook-id");
  if (!webhookId) return NextResponse.json({ error: "missing X-Webhook-Id" }, { status: 400 });

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const event = JSON.parse(rawBody) as Record<string, any>;

  // Idempotency: Stream retries reuse the same X-Webhook-Id -- a duplicate is a no-op.
  const inserted = await db
    .insert(processedWebhookEvents)
    .values({ source: "stream", id: webhookId, eventType: event.type })
    .onConflictDoNothing()
    .returning({ id: processedWebhookEvents.id });

  if (inserted.length === 0) return NextResponse.json({ ok: true, deduped: true });

  try {
    await handleEvent(event);
  } catch (e) {
    // Already recorded as processed; a bug here is caught by reconciliation
    // later, not retried -- Stream's own retry budget is only 15 seconds.
    console.error("Stream webhook handling failed", event.type, e);
  }

  return NextResponse.json({ ok: true });
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function callIdFromEvent(event: Record<string, any>): string | undefined {
  // call_cid is present on every call/session event Stream sends (it's the
  // field the generated event types -- CallEndedEvent, CallSessionEndedEvent,
  // etc. -- all guarantee); a nested event.call?.id is not guaranteed by
  // every event shape, so call_cid is the reliable thing to key off, same as
  // every other handler in this file already does.
  if (typeof event.call_cid === "string") return callIdFromCid(event.call_cid);
  return event.call?.id as string | undefined;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function handleEvent(event: Record<string, any>) {
  switch (event.type) {
    // Fires when the first participant actually joins the call's session --
    // the one place startedAt is ever set. Without this, a meeting can never
    // be "live": deriveMeetingStatus only returns "live" when startedAt is
    // set, and nothing else in the app ever wrote to that column.
    case "call.session_started": {
      const callId = callIdFromEvent(event);
      if (!callId) return;
      await db
        .update(meetings)
        .set({ startedAt: new Date() })
        .where(and(eq(meetings.id, callId), isNull(meetings.startedAt)));
      return;
    }

    // Two distinct Stream events can both mean "this call is over": call.ended
    // (the host explicitly ended it -- call.endCall() client-side) and
    // call.session_ended (the session concluded, e.g. everyone left).
    // Handling both, each idempotent via isNull(endedAt), means the meeting
    // still ends up Ended regardless of which one actually fires for a given
    // call configuration, without either one overwriting an already-recorded
    // endedAt from the other.
    case "call.ended":
    case "call.session_ended": {
      const callId = callIdFromEvent(event);
      if (!callId) return;
      await db
        .update(meetings)
        .set({ endedAt: new Date() })
        .where(and(eq(meetings.id, callId), isNull(meetings.endedAt)));
      return;
    }

    case "call.recording_ready": {
      const callId = callIdFromCid(event.call_cid as string);
      const streamRecordingId = event.call_recording?.session_id as string;
      const url = event.call_recording?.url ?? null;

      const [existing] = await db
        .select({ status: recordings.status })
        .from(recordings)
        .where(eq(recordings.streamRecordingId, streamRecordingId));

      await db
        .insert(recordings)
        .values({
          meetingId: callId,
          // session_id, not egress_id -- matches the REST API's CallRecording
          // shape, which the reconciliation action (meeting-detail.actions.ts)
          // also keys by, so the two paths never create duplicate rows for
          // the same recording.
          streamRecordingId,
          url,
          status: "ready",
          readyAt: new Date(),
        })
        .onConflictDoUpdate({
          target: recordings.streamRecordingId,
          set: { url, status: "ready", readyAt: new Date() },
        });

      // Only notify the first time this specific recording turns ready --
      // the webhook's own X-Webhook-Id dedupe (above) already covers an
      // identical retried delivery, but this also covers the on-demand
      // reconciliation button (meeting-detail.actions.ts) racing ahead of a
      // delayed webhook for the same recording.
      if (existing?.status !== "ready") {
        await notifyRecordingReady(callId, streamRecordingId);
      }
      return;
    }

    case "call.session_participant_joined": {
      const callId = callIdFromCid(event.call_cid as string);
      const userId = event.participant?.user?.id as string | undefined;
      if (!userId) return; // a guest with no Clerk account yet -- not handled until guest access ships
      const [meeting] = await db.select().from(meetings).where(eq(meetings.id, callId));
      await db.insert(meetingParticipants).values({
        meetingId: callId,
        userId,
        role: meeting?.createdBy === userId ? "host" : "participant",
        joinedAt: event.participant?.joined_at ? new Date(event.participant.joined_at) : new Date(),
      });
      return;
    }

    case "call.session_participant_left": {
      const callId = callIdFromCid(event.call_cid as string);
      const userId = event.participant?.user?.id as string | undefined;
      if (!userId) return;
      await db
        .update(meetingParticipants)
        .set({ leftAt: new Date() })
        .where(
          and(
            eq(meetingParticipants.meetingId, callId),
            eq(meetingParticipants.userId, userId),
            isNull(meetingParticipants.leftAt)
          )
        );
      return;
    }

    default:
      return; // other event types aren't relevant to continuity yet
  }
}

/**
 * Recipients are "who's authorized to see this meeting" -- the same
 * boundary requireMeetingContext enforces for notes/tasks/chat (workspace
 * members for a workspace meeting, just the creator for a personal one),
 * not an attempt at "who attended." The notification/email link to the
 * meeting detail page, never the raw Stream recording URL -- access to the
 * actual recording is still gated by that same page's own authorization.
 */
async function notifyRecordingReady(meetingId: string, streamRecordingId: string) {
  const [meeting] = await db.select().from(meetings).where(eq(meetings.id, meetingId));
  if (!meeting) return;

  let wsName: string | null = null;
  let recipientIds: string[];
  if (meeting.workspaceId) {
    // A workspace soft-deleted (workspaces.deletedAt) between the recording
    // being made and this webhook arriving has no accessible membership for
    // anyone (ADR-11, lib/workspace-access.ts) -- querying workspace_members
    // directly here would bypass that and notify people about a recording
    // in a workspace that's supposed to be gone.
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

  const meetingLink = meeting.workspaceId
    ? `${process.env.NEXT_PUBLIC_BASE_URL}/workspaces/${meeting.workspaceId}/meetings/${meeting.id}`
    : `${process.env.NEXT_PUBLIC_BASE_URL}/meeting/${meeting.id}`;
  const payload = { meetingTitle: meeting.title, workspaceName: wsName, meetingUrl: meetingLink };

  for (const userId of recipientIds) {
    const dedupeKey = `recording:${streamRecordingId}:${userId}`;
    // One recipient's failure (a DB hiccup, an email error) must not stop
    // the rest of the workspace from being notified.
    try {
      await createNotificationOnce(userId, "recording_ready", payload, dedupeKey);
      if (await shouldSendMeetingEmails(userId)) {
        const [recipient] = await db.select({ email: users.email }).from(users).where(eq(users.id, userId));
        if (recipient?.email) {
          await sendTransactionalEmail({ dedupeKey, toEmail: recipient.email, type: "recording_ready", payload });
        }
      }
    } catch (e) {
      console.error("recording-ready notification failed", userId, e);
    }
  }
}
