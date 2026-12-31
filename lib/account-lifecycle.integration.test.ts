import { and, eq, inArray, like, or, sql } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { db } from "@/lib/db";
import {
  auditLog,
  emailLog,
  invitations,
  meetingInvitees,
  meetings,
  notifications,
  processedWebhookEvents,
  trialClaims,
  users,
  workspaceMembers,
  workspaces,
} from "@/lib/db/schema";
import { outbox } from "@/lib/test/outbox";
import { receiveWebhook } from "@/lib/webhook-inbox";

// The production pool: a single connection would run "simultaneous" syncs one after another. (Runs before the imports above.)
vi.hoisted(() => Object.assign(process.env, { NODE_ENV: "production" }));

/**
 * Account and workspace lifecycle against a real (test) database: Clerk
 * webhook events, account deletion, workspace soft delete, restore and
 * purge. Clerk's API is mocked; email goes to the test outbox.
 */

type FakeUser = { id: string; updatedAt: number; [k: string]: unknown };
/** Clerk as it is now. Events are snapshots taken from it, so a late one differs from what the API answers. */
const clerk = {
  users: new Map<string, FakeUser>(),
  orgs: new Map<string, string[]>(),
  reads: [] as string[],
  afterRead: null as (() => Promise<void>) | null,
};
const deletedOrgs: string[] = [];
vi.mock("@clerk/nextjs/server", () => ({
  clerkClient: () =>
    Promise.resolve({
      users: {
        getUser: async (id: string) => {
          const u = clerk.users.get(id);
          clerk.reads.push(id);
          await clerk.afterRead?.();
          if (!u) throw Object.assign(new Error("Not Found"), { status: 404 });
          return u;
        },
        getOrganizationMembershipList: async ({ userId }: { userId: string }) => ({ data: (clerk.orgs.get(userId) ?? []).map((id) => ({ organization: { id } })) }),
      },
      organizations: {
        deleteOrganization: (id: string) => {
          deletedOrgs.push(id);
          return Promise.resolve({});
        },
      },
    }),
}));

const { handleClerkEvent } = await import("./clerk-events");
const { restoreWorkspace, runLifecycleSweep, softDeleteWorkspace } = await import("./account-lifecycle");
const { trialEmailHash } = await import("./billing/trial");
const { upsertUserFromClerk, upsertUserProfile } = await import("./clerk-sync");

const run = `lifecycle-${Date.now()}`;
const owner = `${run}-owner`;
const admin = `${run}-admin`;
const member = `${run}-member`;
const solo = `${run}-solo`;
const joiner = `${run}-joiner`;
const viaApp = `${run}-via-app`;
const viaHook = `${run}-via-hook`;
const sharedWs = `${run}-shared`;
const soloWs = `${run}-solo-ws`;
const ownerEmail = `${run}.owner@gmail.com`;
const outsider = `${run}-outsider@example.test`;
const DAY = 86_400_000;

let clock = 1000;
type FakeState = { first: string | null; last: string | null; primary: string | null; emails: { id: string; address: string; verified?: boolean }[]; createdAt: number };
/** Changes the account in Clerk and returns the webhook Clerk would send about it. */
const setClerk = (id: string, s: FakeState) => {
  const updatedAt = ++clock;
  const status = (e: { verified?: boolean }) => ({ status: e.verified === false ? "unverified" : "verified" });
  clerk.users.set(id, { id, firstName: s.first, lastName: s.last, username: null, imageUrl: null, primaryEmailAddressId: s.primary, createdAt: s.createdAt, updatedAt, emailAddresses: s.emails.map((e) => ({ id: e.id, emailAddress: e.address, verification: status(e) })) });
  return {
    type: "user.updated",
    data: { id, first_name: s.first, last_name: s.last, primary_email_address_id: s.primary, created_at: s.createdAt, updated_at: updatedAt, email_addresses: s.emails.map((e) => ({ id: e.id, email_address: e.address, verification: status(e) })) },
  };
};
const clerkUser = (id: string, email: string, first: string) => ({ ...setClerk(id, { first, last: "Test", primary: "e1", emails: [{ id: "e1", address: email }], createdAt: Date.now() }), type: "user.created" });
/** What every server action does first, as this user. */
const request = (id: string) => upsertUserFromClerk(db, clerk.users.get(id) as never);
const stored = async (id: string) => (await db.select({ version: sql<string>`${users}.xmin::text`, name: users.name, email: users.email, imageUrl: users.imageUrl }).from(users).where(eq(users.id, id)))[0];
/** Resolves once Postgres reports n sessions of this test database waiting for a lock. */
const waitingOnLocks = (n: number) =>
  vi.waitFor(
    async () => {
      const [row] = await db.execute<{ n: number }>(sql`SELECT count(*)::int AS n FROM pg_stat_activity WHERE datname = current_database() AND cardinality(pg_blocking_pids(pid)) > 0`);
      expect(row.n).toBe(n);
    },
    { timeout: 15_000, interval: 50 }
  );

beforeAll(async () => {
  vi.stubEnv("TRIAL_ELIGIBLE_FROM", new Date(Date.now() - DAY).toISOString());
  await Promise.all(
    [
      [owner, ownerEmail, "Owner"],
      [admin, `${admin}@example.test`, "Admin"],
      [member, `${member}@example.test`, "Member"],
      [solo, `${solo}@example.test`, "Solo"],
      [joiner, `${joiner}@example.test`, "Joiner"],
    ].map(([id, email, name]) => handleClerkEvent(clerkUser(id, email, name)))
  );
  await db.insert(workspaces).values([
    { id: sharedWs, name: "Shared", createdBy: owner },
    { id: soloWs, name: "Solo", createdBy: solo },
  ]);
  await db.insert(workspaceMembers).values([
    { workspaceId: sharedWs, userId: owner, role: "owner" },
    { workspaceId: sharedWs, userId: member, role: "member", joinedAt: new Date(Date.now() - 3 * DAY) },
    { workspaceId: sharedWs, userId: admin, role: "admin", joinedAt: new Date(Date.now() - DAY) },
    { workspaceId: soloWs, userId: solo, role: "owner" },
  ]);
}, 60_000);

beforeEach(() => outbox.clear());

afterAll(async () => {
  vi.unstubAllEnvs();
  const ids = [owner, admin, member, solo, joiner, viaApp, viaHook, `${run}-guest`, ...[1, 2, 3, 4].map((n) => `${run}-claimer${n}`)];
  await db.delete(processedWebhookEvents).where(like(processedWebhookEvents.id, `${run}%`));
  const ms = await db.select({ id: meetings.id }).from(meetings).where(like(meetings.id, `${run}-%`));
  if (ms.length) await db.delete(meetingInvitees).where(inArray(meetingInvitees.meetingId, ms.map((m) => m.id)));
  await db.delete(meetings).where(like(meetings.id, `${run}-%`));
  await db.delete(notifications).where(inArray(notifications.userId, ids));
  await db.delete(auditLog).where(or(eq(auditLog.workspaceId, sharedWs), eq(auditLog.workspaceId, soloWs)));
  await db.delete(invitations).where(eq(invitations.workspaceId, sharedWs));
  await db.delete(workspaceMembers).where(inArray(workspaceMembers.workspaceId, [sharedWs, soloWs]));
  await db.delete(workspaces).where(inArray(workspaces.id, [sharedWs, soloWs]));
  await db.delete(emailLog).where(like(emailLog.dedupeKey, `%${run}%`));
  await db.delete(trialClaims).where(inArray(trialClaims.emailHash, [ownerEmail, `${admin}@example.test`, `${member}@example.test`, `${solo}@example.test`, `${joiner}@example.test`].map(trialEmailHash)));
  await db.delete(users).where(inArray(users.id, ids));
}, 60000);

describe("Clerk webhook events", () => {
  it("user.created mirrors the profile and starts the trial for an eligible new account", async () => {
    const [u] = await db.select().from(users).where(eq(users.id, owner));
    expect(u.name).toBe("Owner Test");
    expect(u.email).toBe(ownerEmail);
    expect(u.trialEndsAt).not.toBeNull();
  });

  it("the profile is written only when something in it changed", { timeout: 60_000 }, async () => {
    // xmin (`version`) is the transaction that last wrote the row: it moves on any write, even one that sets the same values.
    const first = await stored(member);
    const p = { id: member, name: first.name, email: first.email, imageUrl: first.imageUrl, createdAt: new Date(), updatedAt: 0 };
    clerk.reads.length = 0;
    await Promise.all([1, 2, 3].map(() => upsertUserProfile(db, p)));
    expect(await stored(member)).toEqual(first);
    expect(clerk.reads).toEqual([]);

    const original = clerk.users.get(member)!;
    for (const change of [{ name: "Someone Else" }, { email: `new-${first.email}` }, { imageUrl: "https://img.example.test/a.png" }]) {
      const before = await stored(member);
      clerk.users.set(member, { ...original, ...("name" in change ? { firstName: "Someone", lastName: "Else" } : "email" in change ? { emailAddresses: [{ id: "e1", emailAddress: change.email }] } : change) });
      await request(member);
      const after = await stored(member);
      expect(after).toMatchObject(change);
      expect(after.version).not.toBe(before.version);
    }
    clerk.users.set(member, original);
    await request(member);
    expect(await stored(member)).toMatchObject({ name: first.name, email: first.email, imageUrl: first.imageUrl });
  });

  it("user.updated changes the profile without restarting the trial", async () => {
    const [before] = await db.select().from(users).where(eq(users.id, member));
    await handleClerkEvent({ ...clerkUser(member, `${member}@example.test`, "Renamed"), type: "user.updated" });
    const [after] = await db.select().from(users).where(eq(users.id, member));
    expect(after.name).toBe("Renamed Test");
    expect(after.trialEndsAt?.getTime()).toBe(before.trialEndsAt?.getTime());
  });

  it("a membership created from a pending invitation takes the invitation's role", async () => {
    await db.insert(invitations).values({
      workspaceId: sharedWs,
      email: `${joiner}@example.test`,
      invitedBy: owner,
      role: "admin",
      clerkInvitationId: `${run}-inv`,
      expiresAt: new Date(Date.now() + 7 * DAY),
    });
    clerk.orgs.set(joiner, [sharedWs]);
    await handleClerkEvent({
      type: "organizationMembership.created",
      data: { organization: { id: sharedWs }, public_user_data: { user_id: joiner, identifier: `${joiner}@example.test` }, role: "org:member" },
    });
    const [m] = await db.select().from(workspaceMembers).where(and(eq(workspaceMembers.workspaceId, sharedWs), eq(workspaceMembers.userId, joiner)));
    expect(m.role).toBe("admin");
    const [inv] = await db.select().from(invitations).where(eq(invitations.clerkInvitationId, `${run}-inv`));
    expect(inv.status).toBe("accepted");
  });

  it("a Clerk-side membership removal never removes the owner", async () => {
    clerk.orgs.delete(joiner);
    await handleClerkEvent({ type: "organizationMembership.deleted", data: { organization: { id: sharedWs }, public_user_data: { user_id: owner } } });
    await handleClerkEvent({ type: "organizationMembership.deleted", data: { organization: { id: sharedWs }, public_user_data: { user_id: joiner } } });
    const rows = await db.select().from(workspaceMembers).where(eq(workspaceMembers.workspaceId, sharedWs));
    expect(rows.map((r) => r.userId)).toContain(owner);
    expect(rows.map((r) => r.userId)).not.toContain(joiner);
  });
});

describe("the email on file, whichever way it arrives", { timeout: 60_000 }, () => {
  // One Clerk state, sent as the signed-in user (a request) to one account and as a webhook to the other.
  const both = [viaApp, viaHook];
  type State = { primary: string | null; emails: string[]; first?: string | null };
  const put = (id: string, s: State) => setClerk(id, { first: s.first ?? null, last: null, primary: s.primary, emails: s.emails.map((e) => ({ id: e, address: e && `${id}.${e}@example.test` })), createdAt: 1 }); // before trials began
  /** Applies the state both ways and returns what both accounts now hold, ids removed; fails if they differ. */
  const sync = async (s: State) => {
    put(viaApp, s);
    await Promise.all([request(viaApp), handleClerkEvent(put(viaHook, s))]);
    const [a, b] = (await Promise.all(both.map(async (id) => ({ id, ...(await stored(id)) })))).map((u) => ({ name: u.name.replace(u.id, "ID"), email: u.email.replace(u.id, "ID") }));
    expect(a).toEqual(b);
    return a;
  };

  it("is Clerk's primary address, not the first in the list, and follows it when it changes", async () => {
    expect(await sync({ primary: null, emails: [] })).toMatchObject({ email: "ID@unknown.invalid" }); // nothing known yet
    expect(await sync({ primary: "work", emails: ["old", "work", "home"] })).toEqual({ email: "ID.work@example.test", name: "ID.work" });
    expect((await sync({ primary: "home", emails: ["old", "work", "home"] })).email).toBe("ID.home@example.test");
    expect((await sync({ primary: "home", emails: ["home"] })).email).toBe("ID.home@example.test"); // others removed
    expect((await sync({ primary: "new", emails: ["new"] })).email).toBe("ID.new@example.test"); // primary removed, another took over
  });

  it("is kept when Clerk's data has no usable primary, while the rest still updates", async () => {
    await sync({ primary: "good", emails: ["good"], first: "Ada" });
    for (const [i, s] of [
      { primary: null, emails: [] },
      { primary: null, emails: ["other"] },
      { primary: "gone", emails: ["other"] },
      { primary: "", emails: [""] },
    ].entries()) {
      expect(await sync({ ...s, first: `Ada${i}` })).toEqual({ email: "ID.good@example.test", name: `Ada${i}` });
    }
  });

  it("isn't rewritten by repeated syncs, from either side or both at once, and Clerk isn't asked again", async () => {
    const same = { primary: "good", emails: ["first", "good"], first: "Ada" };
    await sync(same);
    const before = await Promise.all(both.map(stored));
    for (const s of [same, { ...same, primary: null }]) {
      const events = both.map((id) => put(id, s));
      clerk.reads.length = 0;
      await Promise.all(both.flatMap((id, i) => [request(id), handleClerkEvent(events[i]), request(id)]));
      expect(clerk.reads).toEqual([]);
      expect(await Promise.all(both.map(stored))).toEqual(before);
    }
  });
});

describe("profile changes arriving late or twice", { timeout: 60_000 }, () => {
  const id = viaHook;
  const named = (first: string) => setClerk(id, { first, last: null, primary: "e", emails: [{ id: "e", address: `${id}.${first}@example.test` }], createdAt: 1 });
  const holds = (first: string) => ({ name: first, email: `${id}.${first}@example.test` });

  it("an older event after a newer one changes nothing, however often it comes", async () => {
    const older = named("older");
    const newer = named("newer");
    await handleClerkEvent(newer);
    const after = await stored(id);
    expect(after).toMatchObject(holds("newer"));
    await handleClerkEvent(older);
    await Promise.all([older, newer, older].map((e) => handleClerkEvent(e)));
    expect(await stored(id)).toEqual(after); // same row version: not even rewritten
  });

  it("a delivery repeated by Clerk is handled once", async () => {
    const event = named("repeated");
    const outcomes = await Promise.all([1, 2, 3].map(() => receiveWebhook("clerk", `${run}-dup`, event, handleClerkEvent)));
    expect(outcomes.filter((o) => o === "processed")).toHaveLength(1);
    expect(await receiveWebhook("clerk", `${run}-dup`, event, handleClerkEvent)).toBe("duplicate");
    expect(await stored(id)).toMatchObject(holds("repeated"));
  });

  it("a request still holding an older profile doesn't undo a newer change", async () => {
    named("before");
    const held = clerk.users.get(id);
    await handleClerkEvent(named("after"));
    await upsertUserFromClerk(db, held as never);
    expect(await stored(id)).toMatchObject(holds("after"));
  });

  it("a sync that read Clerk before a change can't write after the one that read it later", async () => {
    const first = named("early");
    let release = () => {};
    const held = new Promise<void>((r) => (release = r));
    clerk.reads.length = 0;
    clerk.afterRead = () => held; // the first sync has its answer, and is stuck before writing it
    const one = handleClerkEvent(first);
    await vi.waitFor(() => expect(clerk.reads).toEqual([id]), { timeout: 15_000 });
    clerk.afterRead = null;
    clerk.reads.length = 0;
    const two = handleClerkEvent(named("late"));
    await waitingOnLocks(1);
    expect(clerk.reads).toEqual([]); // it waits its turn before it asks
    release();
    await Promise.all([one, two]);
    expect(await stored(id)).toMatchObject(holds("late"));
  });

  it("if Clerk's API hasn't caught up with the event, the event fails and its retry applies it", async () => {
    named("behind");
    const lagging = clerk.users.get(id)!;
    await handleClerkEvent(named("behind"));
    const event = named("caughtup");
    const current = clerk.users.get(id)!;
    clerk.users.set(id, lagging);
    expect(await receiveWebhook("clerk", `${run}-lag`, event, handleClerkEvent)).toBe("failed");
    expect(await stored(id)).toMatchObject(holds("behind"));
    clerk.users.set(id, current);
    expect(await receiveWebhook("clerk", `${run}-lag`, event, handleClerkEvent)).toBe("processed");
    expect(await stored(id)).toMatchObject(holds("caughtup"));
  });

  it("a late event for an account Clerk has already deleted doesn't create one", async () => {
    const ghost = `${run}-ghost`;
    const event = clerkUser(ghost, `${ghost}@example.test`, "Ghost");
    clerk.users.delete(ghost);
    await handleClerkEvent(event);
    expect(await stored(ghost)).toBeUndefined();
  });
});

describe("an email address that moves between accounts", { timeout: 60_000 }, () => {
  const x = `${run}.x@example.test`;
  const y = `${run}.y@example.test`;
  const has = (id: string, address: string) => setClerk(id, { first: "Same", last: null, primary: "e", emails: [{ id: "e", address }], createdAt: 1 });
  const emails = async () => [(await stored(viaApp)).email, (await stored(viaHook)).email];

  it("goes to its new owner even if they sync first, and the old owner gets their own new one", async () => {
    await handleClerkEvent(has(viaApp, x));
    const oldOwnersEvent = has(viaApp, y);
    await handleClerkEvent(has(viaHook, x)); // before viaApp's change has arrived
    expect(await emails()).toEqual([y, x]);
    const settled = await stored(viaApp);
    await handleClerkEvent(oldOwnersEvent); // arrives at last: nothing left to do
    expect(await stored(viaApp)).toEqual(settled);
  });

  it("two accounts can swap, synced one after the other or at once", async () => {
    has(viaApp, x);
    await handleClerkEvent(has(viaHook, y));
    expect(await emails()).toEqual([x, y]);
    const events = [has(viaApp, y), has(viaHook, x)];
    await Promise.allSettled(events.map((e) => handleClerkEvent(e)));
    await Promise.all(events.map((e) => handleClerkEvent(e))); // whatever lost the race is redelivered
    expect(await emails()).toEqual([y, x]);
  });

  it("an address its holder still has is refused: nothing moves, the failure is recorded, and a retry works once it's free", async () => {
    const before = [await stored(viaApp), await stored(viaHook)]; // y, x
    const claim = has(viaApp, x);
    expect(await receiveWebhook("clerk", `${run}-claim`, claim, handleClerkEvent)).toBe("failed");
    expect([await stored(viaApp), await stored(viaHook)]).toEqual(before);
    const [inbox] = await db.select().from(processedWebhookEvents).where(eq(processedWebhookEvents.id, `${run}-claim`));
    expect(inbox.processedAt).toBeNull();
    expect(inbox.lastError).toContain("EmailConflictError");
    expect(inbox.lastError).not.toContain(x); // ids, not addresses

    // The person themselves isn't locked out meanwhile, and it's reported.
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    await request(viaApp);
    expect(errors.mock.calls.flat().join(" ")).toContain("EmailConflictError");
    errors.mockRestore();
    expect([await stored(viaApp), await stored(viaHook)]).toEqual(before);

    has(viaHook, y);
    expect(await receiveWebhook("clerk", `${run}-claim`, claim, handleClerkEvent)).toBe("processed");
    expect(await emails()).toEqual([x, y]);
  });

  it("claimed by two new accounts at once: one gets it, the other is refused", async () => {
    const z = `${run}.z@example.test`;
    const ids = [1, 2].map((n) => `${run}-claimer${n}`);
    const results = await Promise.allSettled(ids.map((id) => handleClerkEvent(has(id, z))));
    expect(results.map((r) => r.status).sort()).toEqual(["fulfilled", "rejected"]);
    expect(String((results.find((r) => r.status === "rejected") as PromiseRejectedResult).reason)).toContain("EmailConflictError");
    const rows = await db.select().from(users).where(inArray(users.id, ids));
    expect(rows.map((r) => r.email)).toEqual([z]);
    const loser = ids.find((id) => id !== rows[0].id)!;
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    await expect(request(loser)).rejects.toThrow("not synced"); // no row to carry on with
    errors.mockRestore();
  });

  it("taken between the check and the write: the database refuses, and the holder is checked again", async () => {
    const w = `${run}.w@example.test`;
    const winner = `${run}-claimer3`;
    const loser = `${run}-claimer4`;
    has(winner, w);
    const event = has(loser, w);
    let claim: Promise<unknown> = Promise.resolve();
    await db.transaction(async (tx) => {
      await tx.insert(users).values({ id: winner, name: "Same", email: w }); // not committed: the other can't see it
      claim = handleClerkEvent(event).then(() => "written", (e) => String(e));
      await waitingOnLocks(1); // it has passed its check, and waits on the unique index
    });
    expect(await claim).toContain("EmailConflictError");
    expect(await stored(loser)).toBeUndefined();
    expect((await stored(winner)).email).toBe(w);
  });

  it("is let go of by an account Clerk has deleted, before its deletion event arrives", async () => {
    clerk.users.delete(viaHook); // still holds y here
    await handleClerkEvent(has(viaApp, y));
    expect(await emails()).toEqual([y, `${viaHook}@unknown.invalid`]);
  });
});

describe("joining a workspace through Clerk", { timeout: 60_000 }, () => {
  const guest = `${run}-guest`;
  const main = `${guest}@example.test`;
  const second = `${guest}.second@example.test`;
  const membership = (type: "created" | "deleted") => ({
    type: `organizationMembership.${type}`,
    data: { organization: { id: sharedWs }, public_user_data: { user_id: guest, identifier: main }, role: "org:admin" }, // what every invitation carries
  });
  const roleOf = async () => (await db.select().from(workspaceMembers).where(and(eq(workspaceMembers.workspaceId, sharedWs), eq(workspaceMembers.userId, guest))))[0]?.role;
  const invite = (email: string, over: { status?: "pending" | "accepted" | "revoked"; expiresAt?: Date } = {}) =>
    db.insert(invitations).values({ workspaceId: sharedWs, email, invitedBy: owner, role: "member", clerkInvitationId: `${run}-g${++guestInvites}`, expiresAt: new Date(Date.now() + DAY), ...over });
  let guestInvites = 0;

  beforeAll(async () => {
    await handleClerkEvent(setClerk(guest, { first: "Guest", last: null, primary: "m", emails: [{ id: "m", address: main }, { id: "s", address: second }, { id: "u", address: `${guest}.unverified@example.test`, verified: false }], createdAt: 1 }));
  }, 60_000);
  beforeEach(async () => {
    clerk.orgs.set(guest, [sharedWs]);
    await db.delete(workspaceMembers).where(and(eq(workspaceMembers.workspaceId, sharedWs), eq(workspaceMembers.userId, guest)));
    await db.delete(invitations).where(like(invitations.clerkInvitationId, `${run}-g%`));
  }, 60_000);

  it("gives the role that was offered when the invitation went to a second verified address", async () => {
    await invite(second.toUpperCase());
    await Promise.all([1, 2].map(() => handleClerkEvent(membership("created"))));
    expect(await roleOf()).toBe("member");
    const [inv] = await db.select().from(invitations).where(like(invitations.clerkInvitationId, `${run}-g%`));
    expect(inv.status).toBe("accepted");
  });

  it("doesn't let in an expired, revoked or unverified invitation, even after an older accepted one", async () => {
    await invite(main, { status: "accepted" });
    for (const make of [() => invite(second, { expiresAt: new Date(Date.now() - 1000) }), () => invite(main, { status: "revoked" }), () => invite(`${guest}.unverified@example.test`)]) {
      await make();
      await handleClerkEvent(membership("created"));
      expect(await roleOf()).toBeUndefined();
    }
  });

  it("never makes anyone an admin on Clerk's say-so", async () => {
    await handleClerkEvent(membership("created")); // no invitation: added in Clerk's dashboard
    expect(await roleOf()).toBe("member");
  });

  it("a late 'joined' doesn't bring back someone who has left, nor a late 'left' remove someone who is back", async () => {
    await invite(main);
    clerk.orgs.set(guest, []);
    await handleClerkEvent(membership("created"));
    expect(await roleOf()).toBeUndefined();
    clerk.orgs.set(guest, [sharedWs]);
    await handleClerkEvent(membership("created"));
    await handleClerkEvent(membership("deleted"));
    expect(await roleOf()).toBe("member");
    clerk.orgs.set(guest, []);
    await handleClerkEvent(membership("deleted"));
    expect(await roleOf()).toBeUndefined();
  });
});

describe("account deletion", () => {
  it("hands the workspace to the admin, cancels upcoming personal meetings for invitees, and anonymises the account", async () => {
    const personal = `${run}-personal`;
    await db.insert(meetings).values({ id: personal, title: "Coffee", createdBy: owner, scheduledAt: new Date(Date.now() + 2 * DAY) });
    await db.insert(meetingInvitees).values({ meetingId: personal, email: outsider, invitedBy: owner });

    await handleClerkEvent({ type: "user.deleted", data: { id: owner, deleted: true } });

    const [ws] = await db.select().from(workspaces).where(eq(workspaces.id, sharedWs));
    expect(ws.createdBy).toBe(admin); // admin is preferred over the longer-standing member
    expect(ws.deletedAt).toBeNull();
    const [newOwner] = await db.select().from(workspaceMembers).where(and(eq(workspaceMembers.workspaceId, sharedWs), eq(workspaceMembers.userId, admin)));
    expect(newOwner.role).toBe("owner");

    const cancel = outbox.emailsTo(outsider);
    expect(cancel).toHaveLength(1);
    expect(cancel[0].subject).toContain("cancelled");
    expect(String(cancel[0].attachments?.[0].contentType)).toContain("method=CANCEL");
    expect(await db.select().from(meetings).where(eq(meetings.id, personal))).toHaveLength(0);

    const [u] = await db.select().from(users).where(eq(users.id, owner));
    expect(u.deletedAt).not.toBeNull();
    expect(u.name).toBe("Deleted user");
    expect(u.email).not.toBe(ownerEmail);
    expect(u.email).toMatch(/@deleted\.invalid$/);
    // The trial claim survives, so re-creating the account doesn't reset the trial.
    expect(await db.select().from(trialClaims).where(eq(trialClaims.emailHash, trialEmailHash(ownerEmail)))).toHaveLength(1);
  }, 60000); // many sequential writes against the remote test branch

  it("a late user.updated doesn't bring the deleted profile back", async () => {
    await handleClerkEvent({ ...clerkUser(owner, ownerEmail, "Owner"), type: "user.updated" });
    const [u] = await db.select().from(users).where(eq(users.id, owner));
    expect(u.name).toBe("Deleted user");
  });

  it("deleting twice is harmless", async () => {
    await expect(handleClerkEvent({ type: "user.deleted", data: { id: owner } })).resolves.toBeUndefined();
  });
});

describe("workspace deletion", () => {
  it("soft delete cancels upcoming meetings, and the workspace can be restored inside 30 days", async () => {
    const upcoming = `${run}-ws-upcoming`;
    await db.insert(meetings).values({ id: upcoming, title: "Weekly", createdBy: solo, workspaceId: soloWs, scheduledAt: new Date(Date.now() + DAY) });
    await db.insert(meetingInvitees).values({ meetingId: upcoming, email: outsider, invitedBy: solo });

    await softDeleteWorkspace(soloWs, solo);
    const [ws] = await db.select().from(workspaces).where(eq(workspaces.id, soloWs));
    expect(ws.deletedAt).not.toBeNull();
    const [m] = await db.select().from(meetings).where(eq(meetings.id, upcoming));
    expect(m.cancelledAt).not.toBeNull();
    expect(outbox.emailsTo(outsider)).toHaveLength(1);

    expect(await restoreWorkspace(soloWs)).toBe(true);
    const [restored] = await db.select().from(workspaces).where(eq(workspaces.id, soloWs));
    expect(restored.deletedAt).toBeNull();
  });

  it("can't be restored after the window, and the sweep purges it with its meetings and Clerk organisation", async () => {
    await db.update(workspaces).set({ deletedAt: new Date(Date.now() - 31 * DAY) }).where(eq(workspaces.id, soloWs));
    expect(await restoreWorkspace(soloWs)).toBe(false);

    await runLifecycleSweep();
    expect(await db.select().from(workspaces).where(eq(workspaces.id, soloWs))).toHaveLength(0);
    expect(await db.select().from(meetings).where(eq(meetings.workspaceId, soloWs))).toHaveLength(0);
    expect(await db.select().from(workspaceMembers).where(eq(workspaceMembers.workspaceId, soloWs))).toHaveLength(0);
    expect(deletedOrgs).toContain(soloWs);
  });

  it("an account whose only workspace has no one else soft-deletes that workspace", async () => {
    const lonelyWs = `${run}-lonely`;
    await db.insert(workspaces).values({ id: lonelyWs, name: "Lonely", createdBy: member });
    await db.insert(workspaceMembers).values({ workspaceId: lonelyWs, userId: member, role: "owner" });
    await handleClerkEvent({ type: "user.deleted", data: { id: member } });
    const [ws] = await db.select().from(workspaces).where(eq(workspaces.id, lonelyWs));
    expect(ws.deletedAt).not.toBeNull();
    // cleanup for this one-off workspace
    await db.delete(auditLog).where(eq(auditLog.workspaceId, lonelyWs));
    await db.delete(workspaceMembers).where(eq(workspaceMembers.workspaceId, lonelyWs));
    await db.delete(workspaces).where(eq(workspaces.id, lonelyWs));
  });
});
