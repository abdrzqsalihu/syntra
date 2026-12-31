import { eq, like } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { db } from "@/lib/db";
import { guests, meetingParticipants, meetings, meetingSeats, recordings, recordingUsage, users, workspaceMembers, workspaces } from "@/lib/db/schema";
import { stream, type FakeCall } from "@/lib/test/fake-stream";

/**
 * Who may do what in a call, how many fit in it and how long it runs, against
 * the real (test) database and a fake Stream. Nothing here takes a value from
 * the client except the caller's own id, which the actions read from the session.
 */
vi.mock("@/lib/stream-client", async () => (await import("@/lib/test/fake-stream")).streamClientModule);

const access = await import("@/lib/meetingAccess");
const { endOverdueMeetings, enforceLimits, MAX_MEETING_SECONDS, seatsTaken, takeSeat } = await import("@/lib/meeting-limits");
const { handleStreamEvent } = await import("@/lib/stream-events");
// The grants script has no types; only its pure functions are used here.
const { grantChanges, wantedGrants } = (await import("../scripts/setup-stream-access.mjs" as string)) as {
  wantedGrants: (type: string, current: Record<string, string[]>, roles: string[]) => Record<string, string[]>;
  grantChanges: (a: Record<string, string[]>, b: Record<string, string[]>) => unknown[];
};

const run = `lim-${Date.now()}-${process.pid}`;
const host = { id: `${run}-host`, name: "Host" };
const member = { id: `${run}-member`, name: "Member" };
const outsider = { id: `${run}-outsider`, name: "Outsider" };
const ws = `${run}-ws`;
let guest: { id: string; name: string };
let n = 0;

async function newCall(over: Partial<typeof meetings.$inferInsert> = {}): Promise<{ id: string; call: FakeCall }> {
  const id = `${run}-c${++n}`;
  await db.insert(meetings).values({ id, title: "Limits", createdBy: host.id, ...over });
  return { id, call: stream.add(id, host.id) };
}
const event = (type: string, id: string, at = new Date(), extra: Record<string, unknown> = {}) => handleStreamEvent({ type, call_cid: `default:${id}`, created_at: at.toISOString(), ...extra });
/** Someone actually in the call, as Stream sees it and as it tells us. */
async function join(c: { id: string; call: FakeCall }, userId: string, session = `${userId}-s`) {
  c.call.sessionStartedAt ??= new Date();
  c.call.inCall.push({ user: { id: userId }, user_session_id: session });
  await event("call.session_participant_joined", c.id, new Date(), { participant: { user: { id: userId }, user_session_id: session } });
}
async function leave(c: { id: string; call: FakeCall }, userId: string, session = `${userId}-s`) {
  c.call.inCall = c.call.inCall.filter((p) => p.user_session_id !== session);
  await event("call.session_participant_left", c.id, new Date(), { participant: { user: { id: userId }, user_session_id: session } });
}
const row = async (id: string) => (await db.select().from(meetings).where(eq(meetings.id, id)))[0];
const ago = (s: number) => new Date(Date.now() - s * 1000);
const admit = (c: FakeCall, id: string, role = "participant") => c.members.push({ user_id: id, role });

// One flow here is dozens of queries; against a remote database that outlasts the default limit.
vi.setConfig({ testTimeout: 120_000, hookTimeout: 120_000 });

beforeAll(async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  await db.insert(users).values([host, member, outsider].map((u) => ({ ...u, email: `${u.id}@example.test` })));
  await db.insert(workspaces).values({ id: ws, name: "Limits", createdBy: host.id });
  await db.insert(workspaceMembers).values([
    { workspaceId: ws, userId: host.id, role: "owner" },
    { workspaceId: ws, userId: member.id, role: "member" },
  ]);
  const [g] = await db.insert(guests).values({ name: `${run} guest` }).returning();
  guest = { id: g.id, name: g.name };
});
beforeEach(() => stream.reset());
afterAll(async () => {
  vi.restoreAllMocks();
  await db.delete(meetingParticipants).where(like(meetingParticipants.meetingId, `${run}-%`));
  await db.delete(recordings).where(like(recordings.meetingId, `${run}-%`));
  await db.delete(recordingUsage).where(like(recordingUsage.meetingId, `${run}-%`));
  await db.delete(meetings).where(like(meetings.id, `${run}-%`));
  await db.delete(guests).where(eq(guests.id, guest.id));
  await db.delete(workspaceMembers).where(eq(workspaceMembers.workspaceId, ws));
  await db.delete(workspaces).where(eq(workspaces.id, ws));
  await db.delete(users).where(like(users.id, `${run}-%`));
});

describe("roles", () => {
  it("host and cohost (a guest too) can record; participants, people waiting and strangers can't", async () => {
    const c = await newCall();
    admit(c.call, member.id);
    admit(c.call, guest.id, "pending");
    for (const who of [member, guest, outsider]) {
      await expect(access.startRecordingFor(who, c.id)).rejects.toThrow(/Only the host/);
      await expect(access.stopRecordingFor(who, c.id)).rejects.toThrow(/Only the host/);
    }
    expect(stream.count(`startRecording:${c.id}`)).toBe(0);

    await access.startRecordingFor(host, c.id);
    await access.stopRecordingFor(host, c.id);
    await access.respondToRequestFor(host, c.id, guest.id, true);
    await access.setCohostFor(host, c.id, guest.id, true);
    await access.startRecordingFor(guest, c.id);
    await access.stopRecordingFor(guest, c.id);
    expect(c.call.recording).toBe(false);
  });

  it("nobody can make themselves an admin, admit themselves, or remove the host", async () => {
    const c = await newCall();
    admit(c.call, member.id, "cohost");
    admit(c.call, guest.id, "pending");
    await expect(access.setCohostFor(guest, c.id, guest.id, true)).rejects.toThrow();
    await expect(access.setCohostFor(member, c.id, member.id, true)).rejects.toThrow(/Only the host/);
    await expect(access.respondToRequestFor(guest, c.id, guest.id, true)).rejects.toThrow();
    await expect(access.removeFromMeetingFor(member, c.id, host.id)).rejects.toThrow();
  });

  it("the waiting room: a guest gets in only once admitted; a workspace member goes straight in", async () => {
    const c = await newCall({ workspaceId: ws });
    expect(await access.requestToJoinFor(guest, c.id)).toMatchObject({ status: "pending" });
    expect(await access.prepareToJoinFor(guest, c.id)).toMatchObject({ ok: false });
    expect(await access.prepareToJoinFor(outsider, c.id)).toMatchObject({ ok: false });
    expect(await seatsTaken(c.id)).toBe(0);
    await access.respondToRequestFor(host, c.id, guest.id, true);
    expect(await access.prepareToJoinFor(guest, c.id)).toEqual({ ok: true });
    expect(await access.prepareToJoinFor(member, c.id)).toEqual({ ok: true });
  });

  it("someone admitted is recognised however long the call's member list is", async () => {
    const c = await newCall();
    for (let i = 0; i < 120; i++) admit(c.call, `${run}-x${i}`);
    admit(c.call, member.id);
    expect((await access.getAccessFor(member, c.id)).status).toBe("member");
  });

  it("leaving the workspace ends access to its calls and to its recording hours", async () => {
    const other = { id: `${run}-temp`, name: "Temp" };
    await db.insert(users).values({ ...other, email: `${other.id}@example.test` });
    await db.insert(workspaceMembers).values({ workspaceId: ws, userId: other.id, role: "member" });
    const joined = await newCall({ workspaceId: ws });
    await access.getAccessFor(other, joined.id);
    await join(joined, other.id);
    const hosted = await newCall({ workspaceId: ws, createdBy: other.id });
    hosted.call.ownerId = other.id;

    await db.delete(workspaceMembers).where(eq(workspaceMembers.userId, other.id));
    await access.revokeWorkspaceCallsFor(ws, other.id);
    expect(stream.log).toContain(`kicked:${other.id}`);
    expect((await access.getAccessFor(other, joined.id)).status).toBe("none");
    await expect(access.startRecordingFor(other, hosted.id)).rejects.toThrow(/Only members/);
  });

  it("Stream's grants: only admitted roles can join, and nobody can record, change limits or create calls", () => {
    const live = { user: ["create-call", "read-call"], guest: ["join-call"], call_member: ["join-call", "start-recording"], admin: ["update-call-settings", "start-recording", "join-call"], global_admin: ["x"], anonymous: [] };
    const g = wantedGrants("default", live, ["user", "guest", "anonymous", "pending", "participant", "cohost", "admin"]);
    for (const role of ["user", "guest", "anonymous", "call_member", "pending"]) expect(g[role]).toEqual([]);
    for (const role of ["participant", "cohost", "admin"]) {
      expect(g[role]).toContain("join-call");
      for (const p of g[role]) expect(p).not.toMatch(/record|transcri|broadcast|update-call|create-call$|join-ended|any-team-call|settings|permissions|call-member/);
    }
    expect(g.admin).toContain("end-call");
    expect(g.cohost).not.toContain("end-call");
    expect(g.global_admin).toBeUndefined();
    expect(Object.values(wantedGrants("livestream", { user: ["create-call"], host: ["start-recording"] }, [])).flat()).toEqual([]);
    expect(grantChanges(g, g)).toEqual([]);
  });
});

describe("how many people fit", () => {
  it("only as many get the last places as there are, however many ask at once", async () => {
    const c = await newCall();
    const asked = await Promise.all(Array.from({ length: 12 }, (_, i) => takeSeat(c.id, `${run}-p${i}`, 5)));
    expect(asked.filter(Boolean)).toHaveLength(5);
    expect(await seatsTaken(c.id)).toBe(5);
  });

  it("leaving frees a place, a second device doesn't take one, and coming back keeps yours", async () => {
    const c = await newCall();
    const seat = (id: string) => takeSeat(c.id, id, 2, { participants: c.call.inCall, participants_count_by_role: { any: c.call.inCall.length } });
    expect(await seat(host.id)).toBe(true);
    await join(c, host.id);
    await join(c, host.id, "host-phone");
    expect(await seat(member.id)).toBe(true);
    await join(c, member.id);
    expect(await seatsTaken(c.id)).toBe(2);
    expect(await seat(guest.id)).toBe(false);
    expect(await seat(host.id)).toBe(true); // reconnecting
    await db.update(meetingSeats).set({ heldUntil: null }).where(eq(meetingSeats.meetingId, c.id));
    await leave(c, host.id);
    expect(await seat(guest.id)).toBe(false); // still there on the phone
    await leave(c, host.id, "host-phone");
    expect(await seat(guest.id)).toBe(true);
  });

  it("people admitted earlier who have left don't count, and a lost 'left' event doesn't hold a place", async () => {
    const c = await newCall();
    for (let i = 0; i < 40; i++) admit(c.call, `${run}-gone${i}`); // more than Free's 25, none present
    admit(c.call, member.id);
    await db.insert(meetingSeats).values(Array.from({ length: 25 }, (_, i) => ({ meetingId: c.id, userId: `${run}-gone${i}`, sessions: ["old"], updatedAt: ago(600) })));
    expect(await access.prepareToJoinFor(member, c.id)).toEqual({ ok: true });
    expect(await seatsTaken(c.id)).toBe(1);
  });

  it("the 26th person is refused on Free, and the host counts like anyone else", async () => {
    const c = await newCall();
    c.call.sessionStartedAt = new Date();
    for (let i = 0; i < 25; i++) c.call.inCall.push({ user: { id: `${run}-in${i}` }, user_session_id: `s${i}` });
    expect(await access.prepareToJoinFor(host, c.id)).toMatchObject({ ok: false, title: "The call is full" });
    c.call.inCall.pop();
    await db.delete(meetingSeats).where(eq(meetingSeats.meetingId, c.id));
    expect(await access.prepareToJoinFor(host, c.id)).toEqual({ ok: true });
  });

  it("someone who joins Stream directly into a full call is put out; those with a place stay", async () => {
    const c = await newCall();
    c.call.sessionStartedAt = new Date();
    for (let i = 0; i < 25; i++) c.call.inCall.push({ user: { id: `${run}-in${i}` }, user_session_id: `s${i}` });
    await db.insert(meetingSeats).values(c.call.inCall.map((p) => ({ meetingId: c.id, userId: p.user.id, sessions: [p.user_session_id] })));
    await join(c, outsider.id);
    expect(stream.log.filter((l) => l.startsWith("kicked:"))).toEqual([`kicked:${outsider.id}`]);
  });

  it("joining puts Stream's own limits back if they were missing or changed", async () => {
    const c = await newCall();
    c.call.limits = { max_participants: 500, max_participants_exclude_owner: true };
    await access.prepareToJoinFor(host, c.id);
    expect(c.call.limits).toMatchObject({ max_participants: 25, max_participants_exclude_owner: false, max_duration_seconds: MAX_MEETING_SECONDS });
    stream.reset();
    await access.prepareToJoinFor(host, c.id);
    expect(stream.count(`update:${c.id}`)).toBe(0);
  });
});

describe("six hours", () => {
  it("emptying the room for a few minutes doesn't restart the clock; a longer gap is a new meeting", async () => {
    const c = await newCall();
    const start = ago(5 * 3600);
    await event("call.session_started", c.id, start, { session_id: "one" });
    await event("call.session_ended", c.id, ago(600), { session_id: "one" });
    await access.prepareToJoinFor(host, c.id);
    expect(c.call.limits.max_duration_seconds).toBeGreaterThan(3500);
    expect(c.call.limits.max_duration_seconds).toBeLessThanOrEqual(3600); // an hour left, not six
    await event("call.session_started", c.id, ago(300), { session_id: "two" });
    let m = await row(c.id);
    expect(m.sessionStartedAt?.getTime()).toBe(start.getTime());
    expect(m.endedAt).toBeNull(); // live again

    await event("call.session_ended", c.id, ago(200), { session_id: "one" }); // late, about the earlier session
    expect((await row(c.id)).sessionEndedAt).toBeNull();

    await event("call.session_ended", c.id, ago(250), { session_id: "two" });
    const later = new Date(Date.now() + 20 * 60_000);
    await event("call.session_started", c.id, later, { session_id: "three" });
    m = await row(c.id);
    expect(m.sessionStartedAt?.getTime()).toBe(later.getTime());
    expect(m.startedAt?.getTime()).toBe(start.getTime());
  });

  it("a scheduled meeting opened early to test still gets its full time", async () => {
    const c = await newCall({ scheduledAt: new Date() });
    await event("call.session_started", c.id, ago(24 * 3600), { session_id: "early" });
    await event("call.session_ended", c.id, ago(24 * 3600 - 60), { session_id: "early" });
    expect(await access.prepareToJoinFor(host, c.id)).toEqual({ ok: true });
    expect(c.call.limits.max_duration_seconds).toBe(MAX_MEETING_SECONDS);
  });

  it("at the limit the call and its recording end, once, whoever asks", async () => {
    const c = await newCall();
    await event("call.session_started", c.id);
    await join(c, host.id);
    await access.startRecordingFor(host, c.id);
    expect((await enforceLimits(c.id)).endsInS).toBeGreaterThan(MAX_MEETING_SECONDS - 60);
    expect(c.call.endedAt).toBeNull();

    await db.update(meetings).set({ sessionStartedAt: ago(MAX_MEETING_SECONDS + 5) }).where(eq(meetings.id, c.id));
    const asked = await Promise.all([1, 2, 3].map(() => access.meetingLimitsFor(host, c.id)));
    expect(asked.every((a) => a.endsInS === null || a.endsInS <= 0)).toBe(true);
    expect(stream.count(`end:${c.id}`)).toBe(1);
    expect(c.call.recording).toBe(false);
    expect((await row(c.id)).endedAt).not.toBeNull();
    expect(await access.prepareToJoinFor(host, c.id)).toMatchObject({ ok: false, title: "This meeting has ended" });
  });

  it("nobody in the call asking: the scheduled job ends it, and tries again if Stream didn't answer", async () => {
    const c = await newCall();
    await join(c, host.id);
    await db.update(meetings).set({ sessionStartedAt: ago(MAX_MEETING_SECONDS + 60) }).where(eq(meetings.id, c.id));
    stream.fail("end", null);
    await endOverdueMeetings();
    expect((await row(c.id)).sessionEndedAt).toBeNull();
    await endOverdueMeetings();
    expect(c.call.endedAt).not.toBeNull();
  });

  it("a personal room is emptied, never ended for good, and opens again after a break", async () => {
    const c = await newCall({ isPersonalRoom: true });
    await join(c, host.id);
    await db.update(meetings).set({ sessionStartedAt: ago(MAX_MEETING_SECONDS + 5) }).where(eq(meetings.id, c.id));
    await enforceLimits(c.id);
    expect(c.call.endedAt).toBeNull();
    expect(stream.log).toContain(`kicked:${host.id}`);
    c.call.sessionStartedAt = null;

    expect(await access.prepareToJoinFor(host, c.id)).toMatchObject({ ok: false, title: "This meeting reached its time limit" });
    stream.reset();
    await join(c, host.id); // straight through Stream
    expect(stream.log).toContain(`kicked:${host.id}`);

    c.call.sessionStartedAt = null;
    await db.update(meetings).set({ sessionEndedAt: ago(16 * 60) }).where(eq(meetings.id, c.id));
    expect(await access.prepareToJoinFor(host, c.id)).toEqual({ ok: true });
    expect(c.call.limits.max_duration_seconds ?? 0).toBe(0);
  });

  it("time left is told only to people in the call", async () => {
    const c = await newCall();
    await event("call.session_started", c.id);
    expect(await access.meetingLimitsFor(outsider, c.id)).toEqual({ endsInS: null, recordingEndsInS: null });
  });
});
