import { and, eq, inArray } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { db } from "@/lib/db";
import { auditLog, notifications, users, workspaceMembers, workspaces } from "@/lib/db/schema";

/**
 * Ownership transfer and leaving, through the real server actions against
 * the test branch. Clerk is mocked; nothing reaches its API.
 */

type FakeClerkUser = { id: string; username: string; emailAddresses: { emailAddress: string }[] };
let activeUser: FakeClerkUser;
const clerkRemovals: string[] = [];

vi.mock("@clerk/nextjs/server", () => ({
  currentUser: () => Promise.resolve(activeUser),
  clerkClient: () =>
    Promise.resolve({
      users: { getUser: () => Promise.resolve(activeUser) },
      organizations: {
        deleteOrganizationMembership: ({ userId }: { userId: string }) => {
          clerkRemovals.push(userId);
          return Promise.resolve({});
        },
      },
    }),
}));

const { leaveWorkspace, transferOwnership } = await import("./workspace.actions");

const run = `own-${Date.now()}`;
const fake = (id: string): FakeClerkUser => ({ id, username: id, emailAddresses: [{ emailAddress: `${id}@example.test` }] });
const owner = fake(`${run}-owner`);
const member = fake(`${run}-member`);
const outsider = fake(`${run}-outsider`);
const busy = fake(`${run}-busy`); // already owns a workspace on Free
const ws = `${run}-ws`;
const busyWs = `${run}-busy-ws`;
const ids = [owner.id, member.id, outsider.id, busy.id];

const roleOf = async (userId: string) =>
  (await db.select().from(workspaceMembers).where(and(eq(workspaceMembers.workspaceId, ws), eq(workspaceMembers.userId, userId))))[0]?.role;

beforeAll(async () => {
  await db.insert(users).values(ids.map((id) => ({ id, name: id, email: `${id}@example.test` })));
  await db.insert(workspaces).values([
    { id: ws, name: "Ownership Test", createdBy: owner.id },
    { id: busyWs, name: "Busy's own", createdBy: busy.id },
  ]);
  await db.insert(workspaceMembers).values([
    { workspaceId: ws, userId: owner.id, role: "owner" },
    { workspaceId: ws, userId: member.id, role: "member" },
    { workspaceId: ws, userId: busy.id, role: "member" },
    { workspaceId: busyWs, userId: busy.id, role: "owner" },
  ]);
});

afterAll(async () => {
  await db.delete(notifications).where(inArray(notifications.userId, ids));
  await db.delete(auditLog).where(inArray(auditLog.workspaceId, [ws, busyWs]));
  await db.delete(workspaceMembers).where(inArray(workspaceMembers.workspaceId, [ws, busyWs]));
  await db.delete(workspaces).where(inArray(workspaces.id, [ws, busyWs]));
  await db.delete(users).where(inArray(users.id, ids));
});

describe("ownership transfer", () => {
  it("only the owner can transfer", async () => {
    activeUser = member;
    const r = await transferOwnership({ workspaceId: ws, userId: member.id });
    expect(r.ok).toBe(false);
    expect(await roleOf(owner.id)).toBe("owner");
  });

  it("refuses a target who isn't a member", async () => {
    activeUser = owner;
    const r = await transferOwnership({ workspaceId: ws, userId: outsider.id });
    expect(r.ok).toBe(false);
    expect(await roleOf(owner.id)).toBe("owner");
  });

  it("refuses a target whose own plan has no room for another workspace", async () => {
    activeUser = owner;
    const r = await transferOwnership({ workspaceId: ws, userId: busy.id });
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.error).toBe("limit_reached");
      expect(r.message).toContain("Team");
    }
    expect(await roleOf(busy.id)).toBe("member");
  });

  it("the owner can't leave", async () => {
    activeUser = owner;
    expect((await leaveWorkspace({ workspaceId: ws })).ok).toBe(false);
    expect(await roleOf(owner.id)).toBe("owner");
  });

  it("moves ownership, keeps the previous owner as admin, and tells the new owner", async () => {
    activeUser = owner;
    const r = await transferOwnership({ workspaceId: ws, userId: member.id });
    expect(r.ok).toBe(true);
    expect(await roleOf(member.id)).toBe("owner");
    expect(await roleOf(owner.id)).toBe("admin");
    const [w] = await db.select().from(workspaces).where(eq(workspaces.id, ws));
    expect(w.createdBy).toBe(member.id);
    const n = await db.select().from(notifications).where(and(eq(notifications.userId, member.id), eq(notifications.type, "workspace_owner_transferred")));
    expect(n).toHaveLength(1);
  });
});

describe("leaving", () => {
  it("a former owner, now admin, can leave; the membership and Clerk membership go", async () => {
    activeUser = owner;
    const r = await leaveWorkspace({ workspaceId: ws });
    expect(r.ok).toBe(true);
    expect(await roleOf(owner.id)).toBeUndefined();
    expect(clerkRemovals).toContain(owner.id);
    const audit = await db.select().from(auditLog).where(and(eq(auditLog.workspaceId, ws), eq(auditLog.action, "member.leave")));
    expect(audit).toHaveLength(1);
  });

  it("someone who isn't a member can't leave", async () => {
    activeUser = outsider;
    expect((await leaveWorkspace({ workspaceId: ws })).ok).toBe(false);
  });
});
