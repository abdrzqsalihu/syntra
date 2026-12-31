import { and, eq, inArray, like } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { db } from "@/lib/db";
import {
  emailLog,
  meetings,
  notifications,
  processedWebhookEvents,
  recordingFiles,
  recordings,
  recordingUsage,
  subscriptions,
  users,
  workspaceMembers,
  workspaces,
} from "@/lib/db/schema";
import { stream } from "@/lib/test/fake-stream";

/**
 * Recording allowance, takes, recovery and retention, against the real (test)
 * database and a fake Stream. Events go through the same inbox and handler as
 * the webhook route.
 */
vi.mock("@/lib/stream-client", async () => (await import("@/lib/test/fake-stream")).streamClientModule);
vi.mock("@clerk/nextjs/server", () => ({ currentUser: () => Promise.resolve(null), clerkClient: () => Promise.resolve({ organizations: { deleteOrganization: () => Promise.resolve({}) } }) }));

const { committedSeconds, EntitlementError, monthStart, recordingPool, recordingSecondsUsed } = await import("@/lib/billing/entitlements");
const { checkOpenTakes, checkTake, enforceTake, recoverFiles, startTake, stopRecordingIn } = await import("@/lib/recordings");
const { purgeWorkspace } = await import("@/lib/account-lifecycle");
const { handleStreamEvent, notifyRecordingReady } = await import("@/lib/stream-events");
const { runRecordingRetention } = await import("@/lib/retention");
const { freshRecordingUrl } = await import("@/lib/recording-access");
const { receiveWebhook } = await import("@/lib/webhook-inbox");

const run = `rec-${Date.now()}-${process.pid}`;
const HOUR = 3600;
const DAY = 86_400_000;
const NO_LIMIT = 6 * HOUR;
let n = 0;

type Actor = { userId: string };
async function person(): Promise<Actor> {
  const userId = `${run}-u${++n}`;
  await db.insert(users).values({ id: userId, name: "Rec Tester", email: `${userId}@example.test` });
  return { userId };
}
async function workspace(ownerId: string) {
  const id = `${run}-w${++n}`;
  await db.insert(workspaces).values({ id, name: "Rec", createdBy: ownerId });
  await db.insert(workspaceMembers).values({ workspaceId: id, userId: ownerId, role: "owner" });
  return id;
}
async function meeting(createdBy: string, workspaceId: string | null = null) {
  const id = `${run}-m${++n}`;
  await db.insert(meetings).values({ id, title: "Take test", createdBy, workspaceId });
  stream.add(id, createdBy);
  return { id, workspaceId, createdBy };
}
async function subscribe(owner: { type: "user" | "workspace"; id: string }, plan: "pro" | "team", seats = 1) {
  const providerSubscriptionId = `${run}-sub${++n}`;
  await db.insert(subscriptions).values({ ownerType: owner.type, ownerId: owner.id, provider: "bachs", providerSubscriptionId, plan, interval: "month", status: "active", seats, currentPeriodEnd: new Date(Date.now() + 20 * DAY) });
  return providerSubscriptionId;
}
/** Time already recorded this month. */
async function used(ownerType: "user" | "workspace", ownerId: string, seconds: number, requestedAt = new Date()) {
  await db.insert(recordingUsage).values({ id: crypto.randomUUID(), ownerType, ownerId, meetingId: `${run}-past`, status: "settled", usedSeconds: seconds, requestedAt });
}
const event = (type: string, meetingId: string, extra: Record<string, unknown> = {}, at = new Date()) => handleStreamEvent({ type, call_cid: `default:${meetingId}`, created_at: at.toISOString(), ...extra });
const ago = (seconds: number) => new Date(Date.now() - seconds * 1000);
const file = (filename: string, start: Date, seconds: number, session = "s1") => ({
  session_id: session,
  filename,
  url: `https://files.example.test/${filename}?sig=1`,
  start_time: start.toISOString(),
  end_time: new Date(start.getTime() + seconds * 1000).toISOString(),
});
const takes = (meetingId: string) => db.select().from(recordings).where(eq(recordings.meetingId, meetingId)).orderBy(recordings.createdAt);
const usage = async (id: string) => (await db.select().from(recordingUsage).where(eq(recordingUsage.id, id)))[0];
const usageIn = (meetingId: string) => db.select().from(recordingUsage).where(eq(recordingUsage.meetingId, meetingId)).orderBy(recordingUsage.requestedAt);
const filesOf = (id: string) => db.select().from(recordingFiles).where(eq(recordingFiles.recordingId, id));
/** Moves a take into the past, as if it had started then. */
async function backdate(id: string, start: Date) {
  const u = await usage(id);
  await db.update(recordings).set({ createdAt: start, startedAt: start }).where(eq(recordings.id, id));
  await db.update(recordingUsage).set({ requestedAt: start, startedAt: start, authorisedUntil: new Date(start.getTime() + u.reservedSeconds * 1000) }).where(eq(recordingUsage.id, id));
}

// One flow here is dozens of queries; against a remote database that outlasts the default limit.
vi.setConfig({ testTimeout: 240_000, hookTimeout: 120_000 });

/** A take that was asked for, and confirmed by Stream, some seconds ago. */
async function startedAgo(m: { id: string }, egress_id: string, s: number) {
  const [take] = await takes(m.id);
  await backdate(take.id, ago(s + 2));
  await event("call.recording_started", m.id, { egress_id }, ago(s));
  return take;
}

beforeAll(() => {
  vi.stubEnv("RESEND_API_KEY", "");
  vi.spyOn(console, "error").mockImplementation(() => {});
});
beforeEach(() => stream.reset());
afterAll(async () => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  await db.delete(recordings).where(like(recordings.meetingId, `${run}-%`));
  await db.delete(recordingUsage).where(like(recordingUsage.meetingId, `${run}-%`));
  await db.delete(notifications).where(like(notifications.userId, `${run}-%`));
  await db.delete(emailLog).where(like(emailLog.toEmail, `${run}-%`));
  await db.delete(processedWebhookEvents).where(like(processedWebhookEvents.id, `${run}-%`));
  await db.delete(subscriptions).where(like(subscriptions.ownerId, `${run}-%`));
  await db.delete(meetings).where(like(meetings.id, `${run}-%`));
  await db.delete(workspaceMembers).where(like(workspaceMembers.workspaceId, `${run}-%`));
  await db.delete(workspaces).where(like(workspaces.id, `${run}-%`));
  await db.delete(users).where(like(users.id, `${run}-%`));
});

describe("one allowance per payer", () => {
  it("a person's own meetings and the workspaces on their plan share one balance", async () => {
    const { userId } = await person();
    const ws = await workspace(userId);
    const personal = await recordingPool({ workspaceId: null, createdBy: userId });
    const shared = await recordingPool({ workspaceId: ws, createdBy: "someone-else" });
    expect(personal).toMatchObject({ owner: { type: "user", id: userId }, allowanceSeconds: 2 * HOUR });
    expect(shared).toEqual(personal);

    await used("user", userId, 2 * HOUR);
    const m = await meeting(userId, ws);
    await expect(startTake(m, NO_LIMIT)).rejects.toBeInstanceOf(EntitlementError);
    expect(stream.count(`startRecording:${m.id}`)).toBe(0);
    expect(await takes(m.id)).toHaveLength(0);
  });

  it("deleting a workspace and making another doesn't give recorded time back", async () => {
    const { userId } = await person();
    const first = await workspace(userId);
    const m = await meeting(userId, first);
    await startTake(m, NO_LIMIT);
    await startedAgo(m, `${run}-del`, 90 * 60);
    await event("call.recording_stopped", m.id, { egress_id: `${run}-del` });
    await event("call.recording_ready", m.id, { egress_id: `${run}-del`, call_recording: file("del.mp4", ago(90 * 60), 90 * 60) });

    await purgeWorkspace(first);
    expect(await takes(m.id)).toHaveLength(0); // the recording is gone, what it used isn't
    const second = await workspace(userId);
    const pool = await recordingPool({ workspaceId: second, createdBy: userId });
    expect(await committedSeconds(pool)).toBe(90 * 60);
  });

  it("Team: five hours per paid seat, shared by the workspace and separate from the owner's own", async () => {
    const { userId } = await person();
    const ws = await workspace(userId);
    const sub = await subscribe({ type: "workspace", id: ws }, "team", 3);
    await used("user", userId, 2 * HOUR); // the owner's personal hours are gone
    const team = await recordingPool({ workspaceId: ws, createdBy: "a-member" });
    expect(team).toMatchObject({ owner: { type: "workspace", id: ws }, allowanceSeconds: 15 * HOUR });
    expect(await committedSeconds(team)).toBe(0);

    await db.update(subscriptions).set({ seats: 1 }).where(eq(subscriptions.providerSubscriptionId, sub));
    expect((await recordingPool({ workspaceId: ws, createdBy: userId })).allowanceSeconds).toBe(5 * HOUR);
  });

  it("Pro to Free: what was used stays used", async () => {
    const { userId } = await person();
    const sub = await subscribe({ type: "user", id: userId }, "pro");
    await used("user", userId, 3 * HOUR);
    const pro = await recordingPool({ workspaceId: null, createdBy: userId });
    expect(pro.allowanceSeconds - (await committedSeconds(pro))).toBe(7 * HOUR);
    await db.update(subscriptions).set({ status: "canceled", currentPeriodEnd: ago(60) }).where(eq(subscriptions.providerSubscriptionId, sub));
    const m = await meeting(userId);
    await expect(startTake(m, NO_LIMIT)).rejects.toThrow(/2 recording hours/);
  });

  it("the balance starts again on the 1st, UTC", async () => {
    expect(monthStart(new Date("2027-01-01T00:00:00Z")).toISOString()).toBe("2027-01-01T00:00:00.000Z");
    expect(monthStart(new Date("2027-01-01T00:30:00+01:00")).toISOString()).toBe("2026-12-01T00:00:00.000Z");
    const { userId } = await person();
    await used("user", userId, 2 * HOUR, new Date(monthStart().getTime() - 1000));
    const pool = await recordingPool({ workspaceId: null, createdBy: userId });
    expect(await committedSeconds(pool)).toBe(0);
  });
});

describe("starting and stopping", () => {
  it("simultaneous starts never reserve more than what is left", async () => {
    const { userId } = await person();
    const ws = await workspace(userId);
    const all = [await meeting(userId), await meeting(userId, ws), await meeting(userId), await meeting(userId, ws)];
    const results = await Promise.allSettled(all.map((m) => startTake(m, HOUR + 1800)));
    // Two hours: one takes 1 h 30, the next the remaining 30 min, the rest are refused.
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(2);
    const pool = await recordingPool({ workspaceId: null, createdBy: userId });
    expect(await committedSeconds(pool)).toBe(2 * HOUR);
    expect(stream.log.filter((l) => l.startsWith("startRecording"))).toHaveLength(2);
  });

  it("two starts in one meeting make one take", async () => {
    const { userId } = await person();
    const m = await meeting(userId);
    const results = await Promise.allSettled([startTake(m, NO_LIMIT), startTake(m, NO_LIMIT)]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(await takes(m.id)).toHaveLength(1);
  });

  it("a start Stream refuses costs nothing and leaves no recording", async () => {
    const { userId } = await person();
    const m = await meeting(userId);
    stream.fail("startRecording", 400);
    await expect(startTake(m, NO_LIMIT)).rejects.toThrow(/couldn't start/);
    expect(await takes(m.id)).toHaveLength(0);
    expect(await committedSeconds(await recordingPool(m))).toBe(0);
    await expect(startTake(m, NO_LIMIT)).resolves.toBeUndefined(); // and doesn't block the next one
  });

  it("a start that timed out but happened keeps its reservation", async () => {
    const { userId } = await person();
    const m = await meeting(userId);
    stream.calls.get(m.id)!.recording = true;
    stream.fail("startRecording", null);
    await startTake(m, NO_LIMIT);
    expect((await usageIn(m.id))[0].status).toBe("reserved");
  });

  it("a recording is stopped at Stream when its allowance runs out, and only then", async () => {
    const { userId } = await person();
    const m = await meeting(userId);
    await used("user", userId, HOUR);
    await startTake(m, NO_LIMIT);
    await event("call.recording_started", m.id, { egress_id: `${run}-exh` });
    const [take] = await takes(m.id);
    expect((await usage(take.id)).reservedSeconds).toBe(HOUR);
    expect(await enforceTake(m.id)).toBeGreaterThan(HOUR - 60);
    expect(stream.calls.get(m.id)!.recording).toBe(true);

    await backdate(take.id, ago(HOUR + 5));
    expect(await enforceTake(m.id)).toBe(0);
    expect(stream.calls.get(m.id)!.recording).toBe(false);
    expect(await usage(take.id)).toMatchObject({ status: "stopped", stopReason: "allowance" });
    await expect(startTake(m, NO_LIMIT)).rejects.toBeInstanceOf(EntitlementError);
  });

  it("if Stream doesn't answer the stop, the scheduled check stops it", async () => {
    const { userId } = await person();
    const m = await meeting(userId);
    await startTake(m, NO_LIMIT);
    await event("call.recording_started", m.id, { egress_id: `${run}-retry` });
    const [take] = await takes(m.id);
    await backdate(take.id, ago(2 * HOUR + 5));
    stream.fail("stopRecording", null);
    await enforceTake(m.id);
    expect((await usage(take.id)).status).toBe("active");
    await checkTake(await usage(take.id));
    expect(stream.calls.get(m.id)!.recording).toBe(false);
    expect((await usage(take.id)).status).toBe("stopped");
  });

  it("a plan that ends mid-recording ends the recording once the smaller allowance is used", async () => {
    const { userId } = await person();
    const sub = await subscribe({ type: "user", id: userId }, "pro");
    const m = await meeting(userId);
    await startTake(m, NO_LIMIT);
    await event("call.recording_started", m.id, { egress_id: `${run}-down` });
    const [take] = await takes(m.id);
    await backdate(take.id, ago(2 * HOUR + 60));
    await checkTake(await usage(take.id));
    expect(stream.calls.get(m.id)!.recording).toBe(true); // Pro: plenty left
    await db.update(subscriptions).set({ status: "canceled", currentPeriodEnd: ago(1) }).where(eq(subscriptions.providerSubscriptionId, sub));
    await checkTake(await usage(take.id));
    expect(stream.calls.get(m.id)!.recording).toBe(false);
  });

  it("a recording started around Syntra is counted, and stopped at once when nothing is left", async () => {
    const { userId } = await person();
    const m = await meeting(userId);
    await used("user", userId, 2 * HOUR);
    stream.calls.get(m.id)!.recording = true;
    await event("call.recording_started", m.id, { egress_id: `${run}-rogue` });
    expect(stream.calls.get(m.id)!.recording).toBe(false);
    expect(await takes(m.id)).toHaveLength(1);
  });

  it("the end of the call stops its recording", async () => {
    const { userId } = await person();
    const m = await meeting(userId);
    await startTake(m, NO_LIMIT);
    await event("call.recording_started", m.id, { egress_id: `${run}-end` });
    await event("call.ended", m.id);
    expect(stream.calls.get(m.id)!.recording).toBe(false);
    expect((await usageIn(m.id))[0]).toMatchObject({ status: "stopped", stopReason: "meeting_ended" });
  });
});

describe("takes and their files", () => {
  it("stopping and starting again makes a second take; both keep their own file and length", async () => {
    const { userId } = await person();
    const m = await meeting(userId);
    await startTake(m, NO_LIMIT);
    await event("call.recording_started", m.id, { egress_id: `${run}-a` });
    await stopRecordingIn(m.id, "host");
    await event("call.recording_stopped", m.id, { egress_id: `${run}-a` });
    await startTake(m, NO_LIMIT);
    await event("call.recording_started", m.id, { egress_id: `${run}-b` });
    await stopRecordingIn(m.id, "host");

    // The same call session, and the second take's file first.
    const files = [file("take-b.mp4", ago(20), 15), file("take-a.mp4", ago(100), 60)];
    stream.calls.get(m.id)!.files = files;
    await event("call.recording_ready", m.id, { egress_id: `${run}-b`, call_recording: files[0] });
    await event("call.recording_ready", m.id, { egress_id: `${run}-a`, call_recording: files[1] });

    const rows = await takes(m.id);
    expect(rows.map((r) => [r.egressId, r.status, r.durationS])).toEqual([
      [`${run}-a`, "ready", 60],
      [`${run}-b`, "ready", 15],
    ]);
    expect(await freshRecordingUrl(userId, rows[0].id)).toContain("take-a.mp4");
    expect(await freshRecordingUrl(userId, rows[1].id)).toContain("take-b.mp4");
    expect(await recordingSecondsUsed(await recordingPool(m))).toBe(75);
    const outsider = await person();
    expect(await freshRecordingUrl(outsider.userId, rows[0].id)).toBeNull();
  });

  it("a long take in several files is one recording, charged for all of them", async () => {
    const { userId } = await person();
    await subscribe({ type: "user", id: userId }, "pro");
    const m = await meeting(userId);
    await startTake(m, NO_LIMIT);
    const egress_id = `${run}-long`;
    await event("call.recording_started", m.id, { egress_id });
    const start = ago(3 * HOUR);
    const [take] = await takes(m.id);
    await backdate(take.id, start);
    const parts = [file("long-1.mp4", start, 2 * HOUR), file("long-2.mp4", ago(HOUR), HOUR)];
    stream.calls.get(m.id)!.files = parts;

    // The first part can arrive while the recording is still going.
    await event("call.recording_ready", m.id, { egress_id, call_recording: parts[0] });
    expect((await takes(m.id))[0].status).toBe("processing");
    expect((await usage(take.id)).status).toBe("active");

    await event("call.recording_stopped", m.id, { egress_id });
    expect((await usage(take.id)).usedSeconds).toBeGreaterThanOrEqual(3 * HOUR - 5); // the missing hour still counts
    await event("call.recording_ready", m.id, { egress_id, call_recording: parts[1] });
    const rows = await takes(m.id);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ status: "ready", durationS: 3 * HOUR });
    expect(await usage(take.id)).toMatchObject({ status: "settled", usedSeconds: 3 * HOUR });
    expect(await freshRecordingUrl(userId, take.id, 2)).toContain("long-2.mp4");
    expect(await freshRecordingUrl(userId, take.id, 3)).toBeNull();
  });

  it("the same event delivered twice, or again as a new delivery, changes nothing", async () => {
    const { userId } = await person();
    const m = await meeting(userId);
    await startTake(m, NO_LIMIT);
    const egress_id = `${run}-dup`;
    await startedAgo(m, egress_id, 100);
    const ready = { type: "call.recording_ready", call_cid: `default:${m.id}`, created_at: new Date().toISOString(), egress_id, call_recording: file("dup.mp4", ago(100), 90) };
    expect(await receiveWebhook("stream", `${run}-hook-1`, ready, handleStreamEvent)).toBe("processed");
    expect(await receiveWebhook("stream", `${run}-hook-1`, ready, handleStreamEvent)).toBe("duplicate");
    expect(await receiveWebhook("stream", `${run}-hook-2`, ready, handleStreamEvent)).toBe("processed");
    await event("call.recording_started", m.id, { egress_id }, ago(100)); // late repeat

    const rows = await takes(m.id);
    expect(rows).toHaveLength(1);
    expect(await filesOf(rows[0].id)).toHaveLength(1);
    expect(await usage(rows[0].id)).toMatchObject({ status: "settled", usedSeconds: 90 });
    expect(await db.select().from(notifications).where(and(eq(notifications.userId, userId), eq(notifications.type, "recording_ready")))).toHaveLength(1);
  });

  it("recovery restores a take an older version overwrote, without touching the one it kept", async () => {
    const { userId } = await person();
    const m = await meeting(userId);
    const files = [file("old-1.mp4", ago(3 * HOUR), 600), file("old-2.mp4", ago(2 * HOUR), 300)];
    stream.calls.get(m.id)!.files = files;
    // One row for two takes: Stream's session id as its key, the later take's link.
    const [kept] = await db.insert(recordings).values({ meetingId: m.id, streamRecordingId: "s1", url: files[1].url, durationS: 300, status: "ready", createdAt: ago(3 * HOUR) }).returning();
    await recoverFiles(m);
    await recoverFiles(m);
    const rows = await takes(m.id);
    expect(rows).toHaveLength(2);
    expect((await filesOf(kept.id)).map((f) => f.filename)).toEqual(["old-2.mp4"]);
    const restored = rows.find((r) => r.id !== kept.id)!;
    expect(restored).toMatchObject({ status: "ready", durationS: 600 });
    expect(await freshRecordingUrl(userId, restored.id)).toContain("old-1.mp4");
  });
});

describe("stuck and failed recordings", () => {
  it("one that failed before producing a file is marked failed and costs nothing", async () => {
    const { userId } = await person();
    const m = await meeting(userId);
    await startTake(m, NO_LIMIT);
    await event("call.recording_started", m.id, { egress_id: `${run}-fail` });
    await event("call.recording_failed", m.id, { egress_id: `${run}-fail` });
    const [take] = await takes(m.id);
    expect(take.status).toBe("failed");
    expect(await committedSeconds(await recordingPool(m))).toBe(0);
    // If a file turns up after all, it wins.
    await event("call.recording_ready", m.id, { egress_id: `${run}-fail`, call_recording: file("late.mp4", ago(60), 50) });
    expect((await takes(m.id))[0]).toMatchObject({ status: "ready", durationS: 50 });
    expect((await usage(take.id)).usedSeconds).toBe(50);
  });

  it("a failure reported after a file arrived doesn't take the recording away", async () => {
    const { userId } = await person();
    const m = await meeting(userId);
    await startTake(m, NO_LIMIT);
    await startedAgo(m, `${run}-ok`, 60);
    await event("call.recording_ready", m.id, { egress_id: `${run}-ok`, call_recording: file("ok.mp4", ago(60), 50) });
    await event("call.recording_failed", m.id, { egress_id: `${run}-ok` });
    expect((await takes(m.id))[0].status).toBe("ready");
  });

  it("a recording whose webhooks were all lost is found and charged by the scheduled check", async () => {
    const { userId } = await person();
    const m = await meeting(userId);
    await startTake(m, NO_LIMIT);
    const [take] = await takes(m.id);
    await db.update(recordings).set({ createdAt: ago(1800) }).where(eq(recordings.id, take.id));
    await db.update(recordingUsage).set({ requestedAt: ago(1800) }).where(eq(recordingUsage.id, take.id));
    const c = stream.calls.get(m.id)!;
    c.recording = false;
    c.files = [file("lost.mp4", ago(1795), 1200)];
    const ready = await checkTake(await usage(take.id));
    expect(ready).toEqual([take.id]);
    expect((await takes(m.id))[0]).toMatchObject({ status: "ready", durationS: 1200 });
    expect(await usage(take.id)).toMatchObject({ status: "settled", usedSeconds: 1200 });
  });

  it("a take with no file is given six hours, then failed and its time returned; an unreachable Stream fails nothing", async () => {
    const { userId } = await person();
    const m = await meeting(userId);
    await startTake(m, NO_LIMIT);
    const take = await startedAgo(m, `${run}-stuck`, 600);
    await event("call.recording_stopped", m.id, { egress_id: `${run}-stuck` });
    await checkTake(await usage(take.id));
    expect((await takes(m.id))[0].status).toBe("processing");

    await db.update(recordingUsage).set({ stoppedAt: ago(7 * HOUR) }).where(eq(recordingUsage.id, take.id));
    stream.fail("listRecordings", null);
    await expect(checkTake(await usage(take.id))).rejects.toThrow();
    expect((await takes(m.id))[0].status).toBe("processing");

    await checkTake(await usage(take.id));
    expect((await takes(m.id))[0].status).toBe("failed");
    expect(await usage(take.id)).toMatchObject({ status: "released", usedSeconds: 0 });
  });

  it("rows from before the ledger are counted, and an old stuck one stops counting", async () => {
    const { userId } = await person();
    const m = await meeting(userId);
    const [ready, stuck] = await db
      .insert(recordings)
      .values([
        { meetingId: m.id, streamRecordingId: `${run}-old-ready`, status: "ready" as const, durationS: 700, url: "https://files.example.test/x.mp4" },
        { meetingId: m.id, streamRecordingId: `${run}-old-stuck`, status: "processing" as const, createdAt: ago(40 * 24 * HOUR) },
      ])
      .returning();
    await checkOpenTakes(notifyRecordingReady, 15_000);
    expect(await usage(ready.id)).toMatchObject({ status: "settled", usedSeconds: 700 });
    const u = await usage(stuck.id);
    if (u.status !== "released") await checkTake(u); // others' rows may have filled the batch
    expect((await takes(m.id)).find((r) => r.id === stuck.id)!.status).toBe("failed");
    expect(await committedSeconds(await recordingPool(m))).toBe(700);
  });
});

describe("retention", () => {
  async function readyTake(m: Awaited<ReturnType<typeof meeting>>, ended: Date, names: string[]) {
    const id = crypto.randomUUID();
    await db.insert(recordings).values({ id, meetingId: m.id, egressId: `${id}-e`, status: "ready", url: `https://files.example.test/${names[0]}`, createdAt: ended, endedAt: ended, readyAt: ended, durationS: 60 });
    for (const f of names) {
      await db.insert(recordingFiles).values({ recordingId: id, meetingId: m.id, sessionId: "s1", filename: f, startedAt: ended, endedAt: ended, durationS: 60 });
      stream.calls.get(m.id)!.files.push(file(f, ended, 60));
    }
    return id;
  }
  const row = async (id: string) => (await db.select().from(recordings).where(eq(recordings.id, id)))[0];

  it("after 14 days every file of a take goes, and other takes in the call stay", async () => {
    const { userId } = await person();
    const m = await meeting(userId);
    const old = await readyTake(m, new Date(Date.now() - 14 * DAY - 60_000), ["r-old-1.mp4", "r-old-2.mp4"]);
    const young = await readyTake(m, new Date(Date.now() - 13 * DAY), ["r-young.mp4"]);
    const [running] = await db.insert(recordings).values({ meetingId: m.id, status: "processing", createdAt: new Date(Date.now() - 20 * DAY) }).returning();
    await runRecordingRetention();
    expect((await row(old)).deletedAt).not.toBeNull();
    expect((await row(young)).deletedAt).toBeNull();
    expect((await row(running.id)).deletedAt).toBeNull();
    expect(stream.calls.get(m.id)!.files.map((f) => f.filename)).toEqual(["r-young.mp4"]);
    expect(await freshRecordingUrl(userId, old)).toBeNull();
    expect(await db.select().from(notifications).where(and(eq(notifications.userId, userId), eq(notifications.type, "recording_expiring")))).toHaveLength(1);
  });

  it("a file Stream already dropped counts as deleted, and recovery doesn't bring it back", async () => {
    const { userId } = await person();
    const m = await meeting(userId);
    const id = await readyTake(m, new Date(Date.now() - 15 * DAY), ["gone.mp4", "there.mp4"]);
    stream.calls.get(m.id)!.missing.add("gone.mp4"); // still listed
    await runRecordingRetention();
    expect((await row(id)).deletedAt).not.toBeNull();
    expect(stream.log).toContain("deleted:there.mp4");
    await recoverFiles(m);
    expect((await takes(m.id)).filter((r) => !r.deletedAt)).toHaveLength(0);
  });

  it("a failed deletion is retried from where it stopped", async () => {
    const { userId } = await person();
    const m = await meeting(userId);
    const id = await readyTake(m, new Date(Date.now() - 15 * DAY), ["one.mp4", "two.mp4"]);
    const live = vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response("x", { status: 206 }));
    stream.fail("deleteRecording", 500);
    await runRecordingRetention();
    live.mockRestore();
    expect((await row(id)).deletedAt).toBeNull();
    expect((await row(id)).deleteAttemptedAt).not.toBeNull();
    await runRecordingRetention();
    expect((await row(id)).deletedAt).not.toBeNull();
    expect(stream.calls.get(m.id)!.files).toHaveLength(0);
    expect((await db.select().from(recordingFiles).where(inArray(recordingFiles.recordingId, [id]))).every((f) => f.deletedAt)).toBe(true);
  });
});
