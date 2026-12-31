import crypto from "crypto";

import { eq, like } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { db } from "@/lib/db";
import { emailLog, guests, meetingParticipants, meetings, notifications, processedWebhookEvents, recordings, recordingUsage, users } from "@/lib/db/schema";

/**
 * Regression coverage for the "instant meeting stuck showing Scheduled
 * after it ended" bug. Root cause: nothing in the codebase ever wrote
 * `startedAt` (call.session_started was never handled), so deriveMeetingStatus
 * could never reach "live"; and call.ended's id extraction used the less
 * reliable nested `event.call.id` instead of `call_cid`, the field every
 * other handler in this file already keys off.
 *
 * Exercises the real POST handler end to end -- real HMAC signature, real
 * idempotency table, real DB -- rather than testing internals directly, so
 * this proves the actual production code path.
 */

vi.mock("@clerk/nextjs/server", () => ({ currentUser: () => Promise.resolve(null) }));

const { POST } = await import("./route");

const run = `webhook-${Date.now()}`;
const userId = `${run}-user`;
const meetingId = `${run}-meeting`;
const recordingMeetingId = `${run}-recording-meeting`;
const secret = process.env.STREAM_SECRET_KEY!;

function post(body: Record<string, unknown>, webhookId: string) {
  const raw = JSON.stringify(body);
  const signature = crypto.createHmac("sha256", secret).update(raw).digest("hex");
  const req = new Request("http://localhost/api/webhooks/stream", {
    method: "POST",
    headers: { "x-signature": signature, "x-webhook-id": webhookId, "content-type": "application/json" },
    body: raw,
  });
  // NextRequest is a thin wrapper; the route only reads headers/text(), both of which Request already provides.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return POST(req as any);
}

// One flow here is dozens of queries; against a remote database that outlasts the default limit.
vi.setConfig({ testTimeout: 120_000, hookTimeout: 120_000 });

beforeAll(async () => {
  vi.stubEnv("RESEND_API_KEY", ""); // recording_ready notifies + attempts email -- never a real send in tests
  await db.insert(users).values({ id: userId, name: "Webhook Test User", email: `${userId}@example.test` });
  await db.insert(meetings).values({ id: meetingId, title: "Webhook test meeting", createdBy: userId });
  await db.insert(meetings).values({ id: recordingMeetingId, title: "Recording lifecycle test meeting", createdBy: userId });
});

afterAll(async () => {
  vi.unstubAllEnvs();
  await db.delete(processedWebhookEvents).where(like(processedWebhookEvents.id, `${run}-%`));
  await db.delete(emailLog).where(eq(emailLog.toEmail, `${userId}@example.test`));
  await db.delete(notifications).where(eq(notifications.userId, userId));
  await db.delete(meetingParticipants).where(eq(meetingParticipants.meetingId, meetingId));
  await db.delete(recordings).where(eq(recordings.meetingId, recordingMeetingId));
  await db.delete(recordingUsage).where(like(recordingUsage.meetingId, `${run}-%`));
  await db.delete(meetings).where(eq(meetings.id, meetingId));
  await db.delete(meetings).where(eq(meetings.id, recordingMeetingId));
  await db.delete(users).where(eq(users.id, userId));
});

describe("Stream webhook: the instant-meeting lifecycle (session_started -> ended)", () => {
  it("call.session_started sets startedAt, making the meeting live", async () => {
    const res = await post({ type: "call.session_started", call_cid: `default:${meetingId}`, created_at: new Date().toISOString() }, `${run}-started-1`);
    expect(res.status).toBe(200);

    const [row] = await db.select().from(meetings).where(eq(meetings.id, meetingId));
    expect(row?.startedAt).not.toBeNull();
    expect(row?.endedAt).toBeNull();
  });

  it("a participant joining is recorded against the correct meeting", async () => {
    const res = await post(
      {
        type: "call.session_participant_joined",
        call_cid: `default:${meetingId}`,
        participant: { user: { id: userId }, joined_at: new Date().toISOString() },
      },
      `${run}-joined-1`
    );
    expect(res.status).toBe(200);

    const rows = await db.select().from(meetingParticipants).where(eq(meetingParticipants.meetingId, meetingId));
    expect(rows).toHaveLength(1);
    expect(rows[0]?.userId).toBe(userId);
    expect(rows[0]?.role).toBe("host"); // createdBy === userId
  });

  it("call.ended sets endedAt -- the meeting is now Ended, not stuck Scheduled", async () => {
    const res = await post({ type: "call.ended", call_cid: `default:${meetingId}`, call: { id: meetingId } }, `${run}-ended-1`);
    expect(res.status).toBe(200);

    const [row] = await db.select().from(meetings).where(eq(meetings.id, meetingId));
    expect(row?.endedAt).not.toBeNull();
    expect(row?.startedAt).not.toBeNull(); // still set from earlier -- not clobbered
  });

  it("a retried delivery of the same event (same X-Webhook-Id) is deduped, not reapplied", async () => {
    const [before] = await db.select().from(meetings).where(eq(meetings.id, meetingId));

    const res = await post({ type: "call.ended", call_cid: `default:${meetingId}`, call: { id: meetingId } }, `${run}-ended-1`); // same id as above
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.deduped).toBe(true);

    const [after] = await db.select().from(meetings).where(eq(meetings.id, meetingId));
    expect(after?.endedAt?.getTime()).toBe(before?.endedAt?.getTime()); // untouched, not re-timestamped
  });

  it("a second, different ended-type event (call.session_ended) does not overwrite the already-recorded endedAt", async () => {
    const [before] = await db.select().from(meetings).where(eq(meetings.id, meetingId));

    const res = await post({ type: "call.session_ended", call_cid: `default:${meetingId}` }, `${run}-session-ended-1`);
    expect(res.status).toBe(200);

    const [after] = await db.select().from(meetings).where(eq(meetings.id, meetingId));
    expect(after?.endedAt?.getTime()).toBe(before?.endedAt?.getTime());
  });

  it("rejects a request with an invalid signature", async () => {
    const raw = JSON.stringify({ type: "call.ended", call_cid: `default:${meetingId}` });
    const req = new Request("http://localhost/api/webhooks/stream", {
      method: "POST",
      headers: { "x-signature": "0".repeat(64), "x-webhook-id": `${run}-bad-sig`, "content-type": "application/json" },
      body: raw,
    });
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const res = await POST(req as any);
    expect(res.status).toBe(401);
  });
});

describe("Stream webhook: recording lifecycle (started -> ready / started -> failed)", () => {
  it("call.recording_started creates a 'processing' row -- a real signal, not an assumption", async () => {
    const res = await post(
      { type: "call.recording_started", call_cid: `default:${recordingMeetingId}`, egress_id: `${run}-egress-1` },
      `${run}-rec-started-1`
    );
    expect(res.status).toBe(200);

    const rows = await db.select().from(recordings).where(eq(recordings.meetingId, recordingMeetingId));
    expect(rows).toHaveLength(1);
    expect(rows[0]?.status).toBe("processing");
  });

  it("call.recording_ready makes that take ready, matched by its egress id -- not a second row", async () => {
    const res = await post(
      {
        type: "call.recording_ready",
        call_cid: `default:${recordingMeetingId}`,
        egress_id: `${run}-egress-1`,
        call_recording: {
          session_id: `${run}-session-1`,
          filename: "recording.mp4",
          url: "https://example.test/recording.mp4",
          start_time: new Date(Date.now() - 60_000).toISOString(),
          end_time: new Date().toISOString(),
        },
      },
      `${run}-rec-ready-1`
    );
    expect(res.status).toBe(200);

    const rows = await db.select().from(recordings).where(eq(recordings.meetingId, recordingMeetingId));
    expect(rows).toHaveLength(1); // the same take, not a duplicate
    expect(rows[0]?.status).toBe("ready");
    expect(rows[0]?.egressId).toBe(`${run}-egress-1`);
    expect(rows[0]?.durationS).toBe(60);
    expect(rows[0]?.url).toBe("https://example.test/recording.mp4");
  });

  it("a recording_started with no matching ready event ever (missed/delayed) stays processing until the scheduled check settles it -- never silently becomes 'no recording'", async () => {
    const soloMeetingId = `${run}-solo-recording-meeting`;
    await db.insert(meetings).values({ id: soloMeetingId, title: "Solo recording meeting", createdBy: userId });
    try {
      await post({ type: "call.recording_started", call_cid: `default:${soloMeetingId}`, egress_id: `${run}-egress-solo` }, `${run}-rec-started-solo`);
      const rows = await db.select().from(recordings).where(eq(recordings.meetingId, soloMeetingId));
      expect(rows).toHaveLength(1);
      expect(rows[0]?.status).toBe("processing");
    } finally {
      await db.delete(recordings).where(eq(recordings.meetingId, soloMeetingId));
      await db.delete(meetings).where(eq(meetings.id, soloMeetingId));
    }
  });

  it("call.recording_failed marks a processing recording as failed, honestly, instead of leaving it stuck or silently dropped", async () => {
    const failMeetingId = `${run}-fail-recording-meeting`;
    await db.insert(meetings).values({ id: failMeetingId, title: "Failing recording meeting", createdBy: userId });
    try {
      await post({ type: "call.recording_started", call_cid: `default:${failMeetingId}`, egress_id: `${run}-egress-fail` }, `${run}-rec-started-fail`);
      await post({ type: "call.recording_failed", call_cid: `default:${failMeetingId}`, egress_id: `${run}-egress-fail` }, `${run}-rec-failed-1`);

      const rows = await db.select().from(recordings).where(eq(recordings.meetingId, failMeetingId));
      expect(rows).toHaveLength(1); // the started placeholder, updated in place
      expect(rows[0]?.status).toBe("failed");
    } finally {
      await db.delete(recordings).where(eq(recordings.meetingId, failMeetingId));
      await db.delete(meetings).where(eq(meetings.id, failMeetingId));
    }
  });
});

describe("Stream webhook: attendance for guests and rejoins", () => {
  it("records an account-free guest as a guest, once, and a rejoin reopens the same row", async () => {
    const guestMeetingId = `${run}-guest-meeting`;
    await db.insert(meetings).values({ id: guestMeetingId, title: "Guest attendance meeting", createdBy: userId });
    const [guest] = await db.insert(guests).values({ name: "Visiting Guest" }).returning({ id: guests.id });
    const joined = (n: number) =>
      post(
        { type: "call.session_participant_joined", call_cid: `default:${guestMeetingId}`, participant: { user: { id: guest.id }, joined_at: new Date().toISOString() } },
        `${run}-guest-joined-${n}`
      );
    try {
      expect((await joined(1)).status).toBe(200);
      await post({ type: "call.session_participant_left", call_cid: `default:${guestMeetingId}`, participant: { user: { id: guest.id } } }, `${run}-guest-left-1`);
      expect((await joined(2)).status).toBe(200); // a rejoin: a new delivery, not a retry

      const rows = await db.select().from(meetingParticipants).where(eq(meetingParticipants.meetingId, guestMeetingId));
      expect(rows).toHaveLength(1);
      expect(rows[0]?.guestId).toBe(guest.id);
      expect(rows[0]?.userId).toBeNull();
      expect(rows[0]?.leftAt).toBeNull(); // back in the call
    } finally {
      await db.delete(meetingParticipants).where(eq(meetingParticipants.meetingId, guestMeetingId));
      await db.delete(meetings).where(eq(meetings.id, guestMeetingId));
      await db.delete(guests).where(eq(guests.id, guest.id));
    }
  });

  it("ignores a participant Syntra doesn't know rather than failing the delivery", async () => {
    const res = await post(
      { type: "call.session_participant_joined", call_cid: `default:${meetingId}`, participant: { user: { id: "someone-unknown" } } },
      `${run}-unknown-joined`
    );
    expect(res.status).toBe(200);
    const rows = await db.select().from(meetingParticipants).where(eq(meetingParticipants.meetingId, meetingId));
    expect(rows.every((r) => r.userId !== "someone-unknown")).toBe(true);
  });
});
