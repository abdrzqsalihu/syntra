import crypto from "crypto";

import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { db } from "@/lib/db";
import { meetingParticipants, meetings, users } from "@/lib/db/schema";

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

beforeAll(async () => {
  await db.insert(users).values({ id: userId, name: "Webhook Test User", email: `${userId}@example.test` });
  await db.insert(meetings).values({ id: meetingId, title: "Webhook test meeting", createdBy: userId });
}, 30000);

afterAll(async () => {
  await db.delete(meetingParticipants).where(eq(meetingParticipants.meetingId, meetingId));
  await db.delete(meetings).where(eq(meetings.id, meetingId));
  await db.delete(users).where(eq(users.id, userId));
}, 30000);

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
