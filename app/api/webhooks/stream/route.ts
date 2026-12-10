import "server-only";
import { NextRequest, NextResponse } from "next/server";
import { and, eq, isNull } from "drizzle-orm";

import { db } from "@/lib/db";
import { meetingParticipants, meetings, processedWebhookEvents, recordings } from "@/lib/db/schema";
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
async function handleEvent(event: Record<string, any>) {
  switch (event.type) {
    case "call.ended": {
      const callId = event.call?.id as string | undefined;
      if (!callId) return;
      await db.update(meetings).set({ endedAt: new Date() }).where(eq(meetings.id, callId));
      return;
    }

    case "call.recording_ready": {
      const callId = callIdFromCid(event.call_cid as string);
      await db
        .insert(recordings)
        .values({
          meetingId: callId,
          // session_id, not egress_id -- matches the REST API's CallRecording
          // shape, which the reconciliation action (meeting-detail.actions.ts)
          // also keys by, so the two paths never create duplicate rows for
          // the same recording.
          streamRecordingId: event.call_recording?.session_id as string,
          url: event.call_recording?.url ?? null,
          status: "ready",
          readyAt: new Date(),
        })
        .onConflictDoUpdate({
          target: recordings.streamRecordingId,
          set: { url: event.call_recording?.url ?? null, status: "ready", readyAt: new Date() },
        });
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
