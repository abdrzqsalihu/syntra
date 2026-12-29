import { and, eq, inArray, like, or } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { db } from "@/lib/db";
import {
  auditLog,
  emailLog,
  invitations,
  meetingInvitees,
  meetings,
  notifications,
  trialClaims,
  users,
  workspaceMembers,
  workspaces,
} from "@/lib/db/schema";
import { outbox } from "@/lib/test/outbox";

/**
 * Account and workspace lifecycle against a real (test) database: Clerk
 * webhook events, account deletion, workspace soft delete, restore and
 * purge. Clerk's API is mocked; email goes to the test outbox.
 */

const deletedOrgs: string[] = [];
vi.mock("@clerk/nextjs/server", () => ({
  clerkClient: () =>
    Promise.resolve({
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

const run = `lifecycle-${Date.now()}`;
const owner = `${run}-owner`;
const admin = `${run}-admin`;
const member = `${run}-member`;
const solo = `${run}-solo`;
const joiner = `${run}-joiner`;
const sharedWs = `${run}-shared`;
const soloWs = `${run}-solo-ws`;
const ownerEmail = `${run}.owner@gmail.com`;
const outsider = `${run}-outsider@example.test`;
const DAY = 86_400_000;

const clerkUser = (id: string, email: string, first: string, createdAt = Date.now()) => ({
  type: "user.created",
  data: { id, first_name: first, last_name: "Test", email_addresses: [{ id: "e1", email_address: email }], primary_email_address_id: "e1", created_at: createdAt },
});

beforeAll(async () => {
  vi.stubEnv("TRIAL_ELIGIBLE_FROM", new Date(Date.now() - DAY).toISOString());
  for (const [id, email, name] of [
    [owner, ownerEmail, "Owner"],
    [admin, `${admin}@example.test`, "Admin"],
    [member, `${member}@example.test`, "Member"],
    [solo, `${solo}@example.test`, "Solo"],
    [joiner, `${joiner}@example.test`, "Joiner"],
  ]) {
    await handleClerkEvent(clerkUser(id, email, name));
  }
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
});

beforeEach(() => outbox.clear());

afterAll(async () => {
  vi.unstubAllEnvs();
  const ids = [owner, admin, member, solo, joiner];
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
    await handleClerkEvent({ type: "organizationMembership.deleted", data: { organization: { id: sharedWs }, public_user_data: { user_id: owner } } });
    await handleClerkEvent({ type: "organizationMembership.deleted", data: { organization: { id: sharedWs }, public_user_data: { user_id: joiner } } });
    const rows = await db.select().from(workspaceMembers).where(eq(workspaceMembers.workspaceId, sharedWs));
    expect(rows.map((r) => r.userId)).toContain(owner);
    expect(rows.map((r) => r.userId)).not.toContain(joiner);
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
