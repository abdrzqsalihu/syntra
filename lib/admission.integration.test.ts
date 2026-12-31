import { eq, like } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

// Two hosts answering at once needs more than one connection.
vi.hoisted(() => void ((process.env as Record<string, string>).NODE_ENV = "production"));

import { db } from "@/lib/db";
import { guests, meetings, users, workspaceMembers, workspaces } from "@/lib/db/schema";
import { stream, type FakeCall } from "@/lib/test/fake-stream";

/** The door of a meeting: asking, waiting, being removed and coming back. */
vi.mock("@/lib/stream-client", async () => (await import("@/lib/test/fake-stream")).streamClientModule);
const access = await import("@/lib/meetingAccess");

const run = `adm-${Date.now()}-${process.pid}`;
const host = { id: `${run}-host`, name: "Host" };
const cohost = { id: `${run}-cohost`, name: "Cohost" };
const member = { id: `${run}-member`, name: "Member" };
const ws = `${run}-ws`;
let guest: { id: string; name: string };
let n = 0;

vi.setConfig({ testTimeout: 90_000, hookTimeout: 90_000 });

async function newCall(over: Partial<typeof meetings.$inferInsert> = {}): Promise<{ id: string; call: FakeCall }> {
  const id = `${run}-c${++n}`;
  await db.insert(meetings).values({ id, title: "Door", createdBy: host.id, ...over });
  const call = stream.add(id, host.id);
  call.members.push({ user_id: cohost.id, role: "cohost" });
  return { id, call };
}
const of = (c: FakeCall, id: string) => c.members.find((m) => m.user_id === id);
/** What Stream itself would decide, whatever Syntra's screens say. */
const streamAllows = (c: FakeCall, id: string) => !c.blocked.has(id) && ["admin", "cohost", "participant"].includes(of(c, id)?.role ?? "");

async function removedGuest() {
  const c = await newCall();
  await access.requestToJoinFor(guest, c.id);
  await access.respondToRequestFor(host, c.id, guest.id, true);
  expect(streamAllows(c.call, guest.id)).toBe(true);
  await access.removeFromMeetingFor(host, c.id, guest.id);
  return c;
}

beforeAll(async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  await db.insert(users).values([host, cohost, member].map((u) => ({ ...u, email: `${u.id}@example.test` })));
  await db.insert(workspaces).values({ id: ws, name: "Door", createdBy: host.id });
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
  await db.delete(meetings).where(like(meetings.id, `${run}-%`));
  await db.delete(guests).where(eq(guests.id, guest.id));
  await db.delete(workspaceMembers).where(eq(workspaceMembers.workspaceId, ws));
  await db.delete(workspaces).where(eq(workspaces.id, ws));
  await db.delete(users).where(like(users.id, `${run}-%`));
});

describe("someone removed", () => {
  it("can't come back by reopening, asking, or cancelling and asking again", async () => {
    const c = await removedGuest();
    for (let i = 0; i < 2; i++) {
      expect(await access.getAccessFor(guest, c.id, true)).toMatchObject({ status: "denied", removed: true });
      expect(await access.requestToJoinFor(guest, c.id)).toMatchObject({ status: "denied" });
      await access.cancelRequestFor(guest, c.id);
      expect(await access.prepareToJoinFor(guest, c.id)).toMatchObject({ ok: false });
    }
    expect(streamAllows(c.call, guest.id)).toBe(false);
    expect(c.call.blocked.has(guest.id)).toBe(true);
    // A late "let in" from another admin's screen doesn't work either.
    expect(await access.respondToRequestFor(cohost, c.id, guest.id, true)).toMatchObject({ ok: false });
    expect(streamAllows(c.call, guest.id)).toBe(false);
  });

  it("a workspace member, who normally walks in, doesn't either, before or after being allowed to ask", async () => {
    const c = await newCall({ workspaceId: ws });
    expect(await access.getAccessFor(member, c.id)).toMatchObject({ status: "member" });
    await access.removeFromMeetingFor(host, c.id, member.id);
    expect(await access.getAccessFor(member, c.id)).toMatchObject({ status: "denied", removed: true });
    await access.setRejoinFor(host, c.id, member.id, true);
    expect(await access.getAccessFor(member, c.id)).toMatchObject({ status: "none", returning: true });
    expect(streamAllows(c.call, member.id)).toBe(false);
  });

  it("goes blocked -> may ask -> waiting (marked as removed before) -> back in", async () => {
    const c = await removedGuest();
    const list = async () => (await access.admissionsFor(host, c.id))!;
    expect(await list()).toMatchObject({ waiting: [], turnedAway: [{ id: guest.id, state: "blocked", previously: "removed", kind: "guest" }] });

    expect(await access.setRejoinFor(cohost, c.id, guest.id, true)).toEqual({ ok: true });
    expect(await list()).toMatchObject({ waiting: [], turnedAway: [{ state: "restored" }] });
    expect(await access.prepareToJoinFor(guest, c.id)).toMatchObject({ ok: false });

    expect(await access.requestToJoinFor(guest, c.id)).toMatchObject({ status: "pending" });
    expect(await list()).toMatchObject({ waiting: [{ id: guest.id, previously: "removed" }], turnedAway: [] });
    expect(streamAllows(c.call, guest.id)).toBe(false);

    expect(await access.respondToRequestFor(host, c.id, guest.id, true)).toEqual({ ok: true });
    expect(await access.prepareToJoinFor(guest, c.id)).toEqual({ ok: true });
    expect(streamAllows(c.call, guest.id)).toBe(true);
    expect(await list()).toMatchObject({ waiting: [], turnedAway: [{ state: "admitted", previously: "removed" }] });
  });

  it("cancelling the new request keeps the history, and the host can turn it down or block again", async () => {
    const c = await removedGuest();
    await access.setRejoinFor(host, c.id, guest.id, true);
    await access.requestToJoinFor(guest, c.id);
    await access.cancelRequestFor(guest, c.id);
    expect(await access.getAccessFor(guest, c.id)).toMatchObject({ status: "none", returning: true });
    await access.requestToJoinFor(guest, c.id);
    await access.respondToRequestFor(host, c.id, guest.id, false);
    expect(await access.requestToJoinFor(guest, c.id)).toMatchObject({ status: "denied", removed: true });
    await access.setRejoinFor(host, c.id, guest.id, true);
    await access.setRejoinFor(host, c.id, guest.id, false);
    expect(await access.requestToJoinFor(guest, c.id)).toMatchObject({ status: "denied", removed: true });
    expect(c.call.blocked.has(guest.id)).toBe(true);
  });

  it("opening the link again is shown to the host once, and not at all after 'keep out'", async () => {
    const c = await removedGuest();
    const tried = async () => (await access.admissionsFor(host, c.id))!.turnedAway[0].triedAt;
    await access.getAccessFor(guest, c.id); // a poll or reconnect isn't an attempt
    expect(await tried()).toBeNull();
    await access.getAccessFor(guest, c.id, true);
    const first = await tried();
    expect(first).toEqual(expect.any(Number));
    await access.getAccessFor(guest, c.id, true);
    expect(await tried()).toBe(first);
    await access.setRejoinFor(host, c.id, guest.id, false);
    await access.getAccessFor(guest, c.id, true);
    expect(await tried()).toBeNull();
  });

  it("stays out when Stream can't lift the block, and is disconnected when it can't set one", async () => {
    const c = await removedGuest();
    await access.setRejoinFor(host, c.id, guest.id, true);
    await access.requestToJoinFor(guest, c.id);
    stream.fail("unblockUser", 500);
    await expect(access.respondToRequestFor(host, c.id, guest.id, true)).rejects.toThrow();
    expect(await access.getAccessFor(guest, c.id)).toMatchObject({ status: "pending" });

    await access.respondToRequestFor(host, c.id, guest.id, true);
    c.call.inCall.push({ user: { id: guest.id }, user_session_id: "s" });
    stream.fail("blockUser", 500);
    await access.removeFromMeetingFor(host, c.id, guest.id);
    expect(c.call.inCall).toEqual([]);
    expect(streamAllows(c.call, guest.id)).toBe(false);
  });

  it("leaving the workspace doesn't wipe the record", async () => {
    const c = await newCall({ workspaceId: ws });
    await access.getAccessFor(member, c.id);
    await access.removeFromMeetingFor(host, c.id, member.id);
    await access.revokeWorkspaceCallsFor(ws, member.id);
    expect(await access.requestToJoinFor(member, c.id)).toMatchObject({ status: "denied", removed: true });
  });
});

describe("several people acting at once", () => {
  it("one admin admits while another turns down: one answer stands and both are told the truth", async () => {
    const c = await newCall();
    await access.requestToJoinFor(guest, c.id);
    const [yes, no] = await Promise.all([access.respondToRequestFor(host, c.id, guest.id, true), access.respondToRequestFor(cohost, c.id, guest.id, false)]);
    const inside = streamAllows(c.call, guest.id);
    expect(yes.ok).toBe(inside);
    expect(no).toEqual(inside ? { ok: true, note: "Someone else already let them in." } : { ok: true });
  });

  it("a removal beats an automatic admission that was already under way", async () => {
    const c = await newCall({ workspaceId: ws });
    await Promise.all([access.removeFromMeetingFor(host, c.id, member.id), access.getAccessFor(member, c.id), access.getAccessFor(member, c.id)]);
    expect(streamAllows(c.call, member.id)).toBe(false);
    expect(await access.getAccessFor(member, c.id)).toMatchObject({ status: "denied" });
  });

  it("asking twice at once is one request", async () => {
    const c = await newCall();
    await Promise.all([access.requestToJoinFor(guest, c.id), access.requestToJoinFor(guest, c.id)]);
    expect((await access.admissionsFor(host, c.id))!.waiting).toHaveLength(1);
    expect(stream.count(`updateCallMembers:${c.id}`)).toBe(1);
  });
});

describe("who may manage the door", () => {
  it("participants, people waiting and strangers see nothing and change nothing", async () => {
    const c = await removedGuest();
    c.call.members.push({ user_id: member.id, role: "participant" });
    for (const who of [member, guest, { id: `${run}-nobody`, name: "X" }]) {
      expect(await access.admissionsFor(who, c.id)).toBeNull();
      await expect(access.setRejoinFor(who, c.id, guest.id, true)).rejects.toThrow(/Only the host/);
    }
    expect(of(c.call, guest.id)?.custom).toMatchObject({ status: "denied", removed: true });
  });

  it("someone only ever turned down can be allowed to ask again too", async () => {
    const c = await newCall();
    await access.requestToJoinFor(guest, c.id);
    await access.respondToRequestFor(host, c.id, guest.id, false);
    await access.cancelRequestFor(guest, c.id);
    expect(await access.requestToJoinFor(guest, c.id)).toMatchObject({ status: "denied" });
    await access.setRejoinFor(host, c.id, guest.id, true);
    await access.requestToJoinFor(guest, c.id);
    expect((await access.admissionsFor(host, c.id))!.waiting).toMatchObject([{ previously: "declined" }]);
  });

  it("changing someone's meeting role keeps their history", async () => {
    const c = await removedGuest();
    await access.setRejoinFor(host, c.id, guest.id, true);
    await access.requestToJoinFor(guest, c.id);
    await access.respondToRequestFor(host, c.id, guest.id, true);
    await access.setCohostFor(host, c.id, guest.id, true);
    expect(of(c.call, guest.id)).toMatchObject({ role: "cohost", custom: { removed: true } });
  });

  it("people at the door of a very large call are not missed", async () => {
    const c = await newCall();
    for (let i = 0; i < 120; i++) c.call.members.push({ user_id: `${run}-p${i}`, role: "participant" });
    await access.requestToJoinFor(guest, c.id);
    expect((await access.admissionsFor(host, c.id))!.waiting.map((p) => p.id)).toEqual([guest.id]);
  });
});
