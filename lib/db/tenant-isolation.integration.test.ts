import { and, eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { db } from "./client";
import { auditLog, guests, meetingParticipants, meetings, users, workspaceMembers, workspaces } from "./schema";
import { getWorkspaceMembership, performWorkspaceAction, requireWorkspaceRole } from "../workspace-access";

/**
 * Runs against a real local Postgres (see docker-compose.yml). Not a mock --
 * this is exactly the class of bug Technical Specification §Testing calls
 * out as the one to catch before anything else: cross-workspace data leaks
 * and authorization-matrix violations.
 */

const run = `test-${Date.now()}`;
const u1 = `${run}-u1`;
const u2 = `${run}-u2`;
const u3 = `${run}-u3`;
const wsA = `${run}-wsA`;
const wsB = `${run}-wsB`;

beforeAll(async () => {
  await db.insert(users).values([
    { id: u1, name: "User One", email: `${u1}@example.test` },
    { id: u2, name: "User Two", email: `${u2}@example.test` },
    { id: u3, name: "User Three", email: `${u3}@example.test` },
  ]);
  await db.insert(workspaces).values([
    { id: wsA, name: "Workspace A", createdBy: u1 },
    { id: wsB, name: "Workspace B", createdBy: u2 },
  ]);
  await db.insert(workspaceMembers).values([
    { workspaceId: wsA, userId: u1, role: "owner" },
    { workspaceId: wsA, userId: u2, role: "member" },
    { workspaceId: wsB, userId: u2, role: "owner" },
  ]);
});

afterAll(async () => {
  await db.delete(auditLog).where(eq(auditLog.workspaceId, wsA));
  await db.delete(auditLog).where(eq(auditLog.workspaceId, wsB));
  await db.delete(meetingParticipants).where(eq(meetingParticipants.meetingId, `${run}-meeting`));
  await db.delete(meetings).where(eq(meetings.id, `${run}-meeting`));
  await db.delete(guests).where(eq(guests.name, `${run}-guest`));
  await db.delete(workspaceMembers).where(eq(workspaceMembers.workspaceId, wsA));
  await db.delete(workspaceMembers).where(eq(workspaceMembers.workspaceId, wsB));
  await db.delete(workspaces).where(eq(workspaces.id, wsA));
  await db.delete(workspaces).where(eq(workspaces.id, wsB));
  await db.delete(users).where(eq(users.id, u1));
  await db.delete(users).where(eq(users.id, u2));
  await db.delete(users).where(eq(users.id, u3));
});

describe("tenant isolation and authorization, against a real database", () => {
  it("a non-member has no membership row at all -- getWorkspaceMembership returns null", async () => {
    const membership = await getWorkspaceMembership(db, wsA, u3);
    expect(membership).toBeNull();
  });

  it("requireWorkspaceRole throws not_found for a non-member, not a different error shape", async () => {
    await expect(requireWorkspaceRole(db, wsA, u3, "workspace.delete")).rejects.toMatchObject({
      code: "not_found",
    });
  });

  it("a member cannot perform an owner-only action -- forbidden, not silently allowed", async () => {
    await expect(requireWorkspaceRole(db, wsA, u2, "workspace.delete")).rejects.toMatchObject({
      code: "forbidden",
    });
  });

  it("the owner can perform the same owner-only action", async () => {
    const membership = await requireWorkspaceRole(db, wsA, u1, "workspace.delete");
    expect(membership.role).toBe("owner");
  });

  it("cross-workspace isolation: owning workspace B grants no visibility into workspace A's membership for an outsider", async () => {
    // u1 owns workspace A but has never been added to workspace B.
    const membership = await getWorkspaceMembership(db, wsB, u1);
    expect(membership).toBeNull();
  });

  it("membership in workspace A does not leak into a query scoped to workspace B", async () => {
    const rows = await db
      .select()
      .from(workspaceMembers)
      .where(and(eq(workspaceMembers.workspaceId, wsB), eq(workspaceMembers.userId, u1)));
    expect(rows).toHaveLength(0);
  });

  it("performWorkspaceAction writes the audit_log row only on success, scoped to the right workspace", async () => {
    await performWorkspaceAction(
      db,
      { workspaceId: wsA, actorId: u1, action: "workspace.update", targetType: "workspace", targetId: wsA },
      async () => {
        /* the mutation itself is irrelevant to this test */
      }
    );
    const rows = await db.select().from(auditLog).where(eq(auditLog.workspaceId, wsA));
    expect(rows).toHaveLength(1);
    expect(rows[0].actorId).toBe(u1);
    expect(rows[0].action).toBe("workspace.update");
  });

  it("performWorkspaceAction never calls fn, and writes no audit row, when authorization fails first", async () => {
    let called = false;
    await expect(
      performWorkspaceAction(
        db,
        { workspaceId: wsA, actorId: u2, action: "workspace.delete", targetType: "workspace", targetId: wsA },
        async () => {
          called = true;
        }
      )
    ).rejects.toMatchObject({ code: "forbidden" });

    expect(called).toBe(false);
    const rows = await db
      .select()
      .from(auditLog)
      .where(and(eq(auditLog.workspaceId, wsA), eq(auditLog.action, "workspace.delete")));
    expect(rows).toHaveLength(0);
  });

  it("performWorkspaceAction rolls back the mutation if fn throws after authorization passes", async () => {
    const before = await db.select().from(workspaces).where(eq(workspaces.id, wsA));
    const originalName = before[0].name;

    await expect(
      performWorkspaceAction(
        db,
        { workspaceId: wsA, actorId: u1, action: "workspace.update", targetType: "workspace", targetId: wsA },
        async (tx) => {
          await tx.update(workspaces).set({ name: "should not stick" }).where(eq(workspaces.id, wsA));
          throw new Error("simulated failure after the mutation ran");
        }
      )
    ).rejects.toThrow("simulated failure");

    const after = await db.select().from(workspaces).where(eq(workspaces.id, wsA));
    expect(after[0].name).toBe(originalName); // the transaction rolled back, not just the audit row
  });

  it("the database rejects a meeting_participants row with neither a user nor a guest", async () => {
    await db.insert(meetings).values({ id: `${run}-meeting`, title: "Test meeting", createdBy: u1 });
    await expect(
      db.insert(meetingParticipants).values({ meetingId: `${run}-meeting`, role: "participant" })
    ).rejects.toThrow();
  });

  it("the database rejects a meeting_participants row with both a user and a guest", async () => {
    const [guest] = await db
      .insert(guests)
      .values({ name: `${run}-guest` })
      .returning({ id: guests.id });
    await expect(
      db
        .insert(meetingParticipants)
        .values({ meetingId: `${run}-meeting`, userId: u1, guestId: guest.id, role: "participant" })
    ).rejects.toThrow();
  });

  it("the database enforces unique emails on users", async () => {
    await expect(
      db.insert(users).values({ id: `${run}-dupe`, name: "Dup", email: `${u1}@example.test` })
    ).rejects.toThrow();
  });
});
