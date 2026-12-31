import { and, eq, inArray } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { createNotificationOnce } from "@/lib/notify";
import { db } from "@/lib/db";
import { auditLog, emailLog, invitations, meetings, notifications, rateLimits, subscriptions, users, workspaceMembers, workspaces } from "@/lib/db/schema";
import { sendTransactionalEmail } from "@/lib/email/resend";
import { processDueMeetingReminders, processMissedMeetings } from "@/lib/scheduled-notifications";

/**
 * Covers the product-completion phase's new workstreams against the real
 * database: role-change permission boundaries (changeMemberRole), invitation
 * resend (revoke-then-recreate, since Clerk has no resend endpoint), and the
 * idempotency guarantees the reminder/missed-meeting/email systems depend
 * on. Clerk's API is mocked, as in the other integration tests -- never
 * called for real. Resend is exercised through its real "no API key
 * configured" failure path (deterministic, no network), which is enough to
 * verify the email_log dedupe/claim behavior without a live provider account.
 */

type FakeClerkUser = {
  id: string;
  username: string;
  emailAddresses: { emailAddress: string }[];
};

let activeUser: FakeClerkUser;
let revokeCalls = 0;
let createCalls = 0;
let failNextCreate = false;

vi.mock("@clerk/nextjs/server", () => ({
  currentUser: () => Promise.resolve(activeUser),
  clerkClient: () =>
    Promise.resolve({
      users: { getUser: () => Promise.resolve(activeUser) },
      organizations: {
        createOrganizationInvitation: () => {
          if (failNextCreate) {
            failNextCreate = false;
            return Promise.reject(new Error("simulated Clerk outage"));
          }
          createCalls++;
          // Prefixed with this file's own `run` id -- another integration
          // test file mocks the same Clerk method and, since both run
          // concurrently against the same real database, a bare counter
          // would collide on invitations.clerk_invitation_id's unique index.
          return Promise.resolve({ id: `clerk_invite_${run}_${createCalls}` });
        },
        revokeOrganizationInvitation: () => {
          revokeCalls++;
          return Promise.resolve({});
        },
      },
    }),
}));

const { changeMemberRole, resendInvitation } = await import("./workspace.actions");

const run = `flows-${Date.now()}`;
const ownerId = `${run}-owner`;
const adminAId = `${run}-adminA`;
const adminBId = `${run}-adminB`;
const memberId = `${run}-member`;
const workspaceId = `${run}-ws`;

const owner: FakeClerkUser = { id: ownerId, username: "owner", emailAddresses: [{ emailAddress: `${ownerId}@example.test` }] };
const adminA: FakeClerkUser = { id: adminAId, username: "adminA", emailAddresses: [{ emailAddress: `${adminAId}@example.test` }] };

const asOwner = () => {
  activeUser = owner;
};
const asAdminA = () => {
  activeUser = adminA;
};

beforeAll(async () => {
  await db.insert(users).values([
    { id: ownerId, name: "Owner", email: owner.emailAddresses[0].emailAddress },
    { id: adminAId, name: "Admin A", email: adminA.emailAddresses[0].emailAddress },
    { id: adminBId, name: "Admin B", email: `${adminBId}@example.test` },
    { id: memberId, name: "Member", email: `${memberId}@example.test` },
  ]);
  await db.insert(workspaces).values({ id: workspaceId, name: "Flows Test Workspace", createdBy: ownerId });
  await db.insert(workspaceMembers).values([
    { workspaceId, userId: ownerId, role: "owner" },
    { workspaceId, userId: adminAId, role: "admin" },
    { workspaceId, userId: adminBId, role: "admin" },
    { workspaceId, userId: memberId, role: "member" },
  ]);
  // A Team plan with room to spare, so the Free member limit (members +
  // pending invitations) doesn't interfere with the invitation tests.
  await db.insert(subscriptions).values({
    ownerType: "workspace",
    ownerId: workspaceId,
    plan: "team",
    interval: "month",
    status: "active",
    seats: 50,
    providerSubscriptionId: `sub_${run}`,
    currentPeriodEnd: new Date(Date.now() + 30 * 86_400_000),
  });
});

afterAll(async () => {
  await db.delete(auditLog).where(eq(auditLog.workspaceId, workspaceId));
  await db.delete(subscriptions).where(eq(subscriptions.providerSubscriptionId, `sub_${run}`));
  await db.delete(invitations).where(eq(invitations.workspaceId, workspaceId));
  await db.delete(workspaceMembers).where(eq(workspaceMembers.workspaceId, workspaceId));
  await db.delete(workspaces).where(eq(workspaces.id, workspaceId));
  await db.delete(notifications).where(eq(notifications.userId, ownerId));
  await db.delete(meetings).where(eq(meetings.createdBy, ownerId));
  await db.delete(emailLog).where(eq(emailLog.toEmail, "nobody-flows@example.test"));
  await db.delete(emailLog).where(eq(emailLog.toEmail, owner.emailAddresses[0].emailAddress));
  await db.delete(rateLimits).where(eq(rateLimits.key, `invite:${workspaceId}`));
  for (const id of [ownerId, adminAId, adminBId, memberId]) {
    await db.delete(users).where(eq(users.id, id));
  }
  // This file's cleanup spans ~8 deletes against the real Neon dev
  // database -- the default 10s hook timeout is occasionally too tight
  // under cold-start/slow-connection conditions, even though every
  // individual query is fast.
}, 30000);

describe("role management permission boundaries (changeMemberRole)", () => {
  it("an admin can promote a plain member to admin", async () => {
    asAdminA();
    const res = await changeMemberRole({ workspaceId, userId: memberId, role: "admin" });
    expect(res.ok).toBe(true);

    const [row] = await db
      .select()
      .from(workspaceMembers)
      .where(and(eq(workspaceMembers.workspaceId, workspaceId), eq(workspaceMembers.userId, memberId)));
    expect(row?.role).toBe("admin");

    // put it back for the rest of the suite
    asOwner();
    await changeMemberRole({ workspaceId, userId: memberId, role: "member" });
  });

  it("an admin cannot change another admin's role", async () => {
    asAdminA();
    const res = await changeMemberRole({ workspaceId, userId: adminBId, role: "member" });
    expect(res).toMatchObject({ ok: false, error: "not_found" }); // forbidden collapses to not_found, see fromCaught

    const [row] = await db
      .select()
      .from(workspaceMembers)
      .where(and(eq(workspaceMembers.workspaceId, workspaceId), eq(workspaceMembers.userId, adminBId)));
    expect(row?.role).toBe("admin"); // unchanged
  });

  it("nobody can change the owner's role, including the owner themselves", async () => {
    asOwner();
    const res = await changeMemberRole({ workspaceId, userId: ownerId, role: "admin" });
    expect(res).toMatchObject({ ok: false, error: "not_found" });

    const [row] = await db
      .select()
      .from(workspaceMembers)
      .where(and(eq(workspaceMembers.workspaceId, workspaceId), eq(workspaceMembers.userId, ownerId)));
    expect(row?.role).toBe("owner");
  });

  it("the owner can change an admin's role", async () => {
    asOwner();
    const res = await changeMemberRole({ workspaceId, userId: adminBId, role: "member" });
    expect(res.ok).toBe(true);

    const [row] = await db
      .select()
      .from(workspaceMembers)
      .where(and(eq(workspaceMembers.workspaceId, workspaceId), eq(workspaceMembers.userId, adminBId)));
    expect(row?.role).toBe("member");

    await changeMemberRole({ workspaceId, userId: adminBId, role: "admin" }); // restore
  });
});

describe("invitation resend (revoke-then-recreate, against a real database)", () => {
  it("resending a pending invitation revokes the old one and creates a fresh one for the same email/role", async () => {
    asOwner();
    const { inviteMember } = await import("./workspace.actions");
    const first = await inviteMember({ workspaceId, email: "resend-target@example.test", role: "member" });
    expect(first.ok).toBe(true);
    if (!first.ok) return;

    const revokedBefore = revokeCalls;
    const res = await resendInvitation({ workspaceId, invitationId: first.data.invitationId });
    expect(res.ok).toBe(true);
    expect(revokeCalls).toBe(revokedBefore + 1); // Clerk's invitation was revoked, not left dangling
    if (!res.ok) return;
    expect(res.data.invitationId).not.toBe(first.data.invitationId);

    const [oldRow] = await db.select().from(invitations).where(eq(invitations.id, first.data.invitationId));
    expect(oldRow?.status).toBe("revoked");

    const [newRow] = await db.select().from(invitations).where(eq(invitations.id, res.data.invitationId));
    expect(newRow?.status).toBe("pending");
    expect(newRow?.email).toBe("resend-target@example.test");
    expect(newRow?.role).toBe("member");
    expect(newRow?.workspaceId).toBe(workspaceId);

    // only one active (pending) invitation exists for this email -- resend
    // replaces, it never leaves two conflicting active invitations around.
    const pendingForEmail = await db
      .select()
      .from(invitations)
      .where(and(eq(invitations.workspaceId, workspaceId), eq(invitations.email, "resend-target@example.test"), eq(invitations.status, "pending")));
    expect(pendingForEmail).toHaveLength(1);
  });

  it("a revoked invitation cannot be resent", async () => {
    asOwner();
    const { inviteMember, revokeInvitation } = await import("./workspace.actions");
    const invite = await inviteMember({ workspaceId, email: "revoked-target@example.test", role: "member" });
    expect(invite.ok).toBe(true);
    if (!invite.ok) return;
    await revokeInvitation({ workspaceId, invitationId: invite.data.invitationId });

    const res = await resendInvitation({ workspaceId, invitationId: invite.data.invitationId });
    expect(res).toMatchObject({ ok: false, error: "not_found" });
  });

  it("if creating the replacement fails, the old invitation stays revoked instead of silently reverting to pending", async () => {
    asOwner();
    const { inviteMember } = await import("./workspace.actions");
    const invite = await inviteMember({ workspaceId, email: "partial-failure-target@example.test", role: "member" });
    expect(invite.ok).toBe(true);
    if (!invite.ok) return;

    failNextCreate = true; // the replacement's Clerk call throws
    const res = await resendInvitation({ workspaceId, invitationId: invite.data.invitationId });
    expect(res).toMatchObject({ ok: false, error: "internal_error" });

    // Step 1 (revoking the old one, including the real Clerk call) already
    // committed -- it must not have been rolled back just because step 2
    // failed afterward, or our DB would disagree with Clerk about whether
    // the old invitation link still works.
    const [oldRow] = await db.select().from(invitations).where(eq(invitations.id, invite.data.invitationId));
    expect(oldRow?.status).toBe("revoked");

    // And no replacement was left half-created either.
    const anyPending = await db
      .select()
      .from(invitations)
      .where(and(eq(invitations.workspaceId, workspaceId), eq(invitations.email, "partial-failure-target@example.test"), eq(invitations.status, "pending")));
    expect(anyPending).toHaveLength(0);
  });

  it("two concurrent resend requests on the same invitation don't both create a replacement", async () => {
    asOwner();
    const { inviteMember } = await import("./workspace.actions");
    const invite = await inviteMember({ workspaceId, email: "concurrent-resend-target@example.test", role: "member" });
    expect(invite.ok).toBe(true);
    if (!invite.ok) return;

    const [a, b] = await Promise.all([
      resendInvitation({ workspaceId, invitationId: invite.data.invitationId }),
      resendInvitation({ workspaceId, invitationId: invite.data.invitationId }),
    ]);
    const succeeded = [a, b].filter((r) => r.ok);
    expect(succeeded).toHaveLength(1); // the atomic claim lets exactly one through

    const pendingForEmail = await db
      .select()
      .from(invitations)
      .where(
        and(
          eq(invitations.workspaceId, workspaceId),
          eq(invitations.email, "concurrent-resend-target@example.test"),
          eq(invitations.status, "pending")
        )
      );
    expect(pendingForEmail).toHaveLength(1); // never two conflicting active invitations
  });
});

describe("notification dedupe (createNotificationOnce)", () => {
  it("the same dedupeKey never creates a second notification row", async () => {
    const dedupeKey = `${run}-dedupe-test`;
    await createNotificationOnce(ownerId, "meeting_reminder", { meetingTitle: "x" }, dedupeKey);
    await createNotificationOnce(ownerId, "meeting_reminder", { meetingTitle: "x" }, dedupeKey);

    const rows = await db.select().from(notifications).where(eq(notifications.dedupeKey, dedupeKey));
    expect(rows).toHaveLength(1);
  });
});

describe("meeting reminders and missed meetings (recipient = creator only, real database)", () => {
  it("a meeting starting within 15 minutes gets exactly one reminder, even if processed twice", async () => {
    const meetingId = `${run}-meeting-reminder`;
    const scheduledAt = new Date(Date.now() + 10 * 60 * 1000);
    await db.insert(meetings).values({ id: meetingId, title: "Soon", scheduledAt, createdBy: ownerId });

    await processDueMeetingReminders();
    await processDueMeetingReminders(); // simulates an overlapping/duplicate cron run

    const rows = await db
      .select()
      .from(notifications)
      .where(and(eq(notifications.userId, ownerId), eq(notifications.type, "meeting_reminder")));
    const forThisMeeting = rows.filter((r) => (r.payload as { meetingTitle?: string }).meetingTitle === "Soon");
    expect(forThisMeeting).toHaveLength(1);
  });

  it("a meeting that never started, well past its scheduled time, generates exactly one missed-meeting notification for its creator", async () => {
    const meetingId = `${run}-meeting-missed`;
    const scheduledAt = new Date(Date.now() - 45 * 60 * 1000);
    await db.insert(meetings).values({ id: meetingId, title: "Ghost", scheduledAt, createdBy: ownerId });

    await processMissedMeetings();
    await processMissedMeetings();

    const rows = await db
      .select()
      .from(notifications)
      .where(and(eq(notifications.userId, ownerId), eq(notifications.type, "meeting_missed")));
    const forThisMeeting = rows.filter((r) => (r.payload as { meetingTitle?: string }).meetingTitle === "Ghost");
    expect(forThisMeeting).toHaveLength(1);
  });

  it("a backlog of old, never-started meetings can't crowd an upcoming meeting out of the reminder batch", async () => {
    // Regression: the query used to have no lower bound, so enough stale
    // meetings filled the batch limit and upcoming ones were never reached.
    const stale = Array.from({ length: 60 }, (_, i) => ({
      id: `${run}-stale-${i}`,
      title: "Stale",
      scheduledAt: new Date(Date.now() - (2 + i) * 60 * 60 * 1000),
      createdBy: ownerId,
    }));
    await db.insert(meetings).values(stale);
    const meetingId = `${run}-meeting-after-backlog`;
    await db.insert(meetings).values({ id: meetingId, title: "After backlog", scheduledAt: new Date(Date.now() + 5 * 60 * 1000), createdBy: ownerId });

    await processDueMeetingReminders();

    const [row] = await db.select().from(meetings).where(eq(meetings.id, meetingId));
    expect(row?.reminderSentForScheduledAt).not.toBeNull();
    // Remove the backlog so later tests in this file don't process it.
    await db.delete(meetings).where(inArray(meetings.id, stale.map((m) => m.id)));
  });

  it("a meeting that started a few minutes ago without a reminder still gets one, but not hours later", async () => {
    const lateId = `${run}-meeting-late`;
    const oldId = `${run}-meeting-too-old`;
    await db.insert(meetings).values([
      { id: lateId, title: "Late run", scheduledAt: new Date(Date.now() - 3 * 60 * 1000), createdBy: ownerId },
      { id: oldId, title: "Too old", scheduledAt: new Date(Date.now() - 3 * 60 * 60 * 1000), createdBy: ownerId },
    ]);

    await processDueMeetingReminders();

    const [late] = await db.select().from(meetings).where(eq(meetings.id, lateId));
    const [old] = await db.select().from(meetings).where(eq(meetings.id, oldId));
    expect(late?.reminderSentForScheduledAt).not.toBeNull();
    expect(old?.reminderSentForScheduledAt).toBeNull();
  });

  it("a cancelled meeting never gets a reminder or a missed notification", async () => {
    const meetingId = `${run}-meeting-cancelled`;
    const scheduledAt = new Date(Date.now() - 45 * 60 * 1000);
    await db.insert(meetings).values({ id: meetingId, title: "Cancelled", scheduledAt, createdBy: ownerId, cancelledAt: new Date() });

    await processDueMeetingReminders();
    await processMissedMeetings();

    const rows = await db.select().from(meetings).where(eq(meetings.id, meetingId));
    expect(rows[0]?.reminderSentForScheduledAt).toBeNull();
    expect(rows[0]?.missedNotifiedForScheduledAt).toBeNull();
  });
});

describe("email delivery idempotency (lib/email/resend.ts, real email_log table, no provider call)", () => {
  // Deliberately exercising the "no provider configured" path, not a mock
  // of Resend itself -- stubbed per-test (not globally) so this stays
  // correct and network-free even now that a real RESEND_API_KEY is
  // configured in this dev environment, rather than ever actually emailing
  // the fake "nobody-flows@example.test" address.
  beforeAll(() => {
    vi.stubEnv("RESEND_API_KEY", "");
  });
  afterAll(() => {
    vi.unstubAllEnvs();
  });

  it("the same dedupeKey only ever creates one email_log row, even sent twice", async () => {
    const dedupeKey = `${run}-email-dedupe`;
    await sendTransactionalEmail({
      dedupeKey,
      toEmail: "nobody-flows@example.test",
      type: "meeting_reminder",
      payload: { meetingTitle: "x", scheduledAt: new Date().toISOString(), workspaceName: null, meetingUrl: "https://example.test" },
    });
    await sendTransactionalEmail({
      dedupeKey,
      toEmail: "nobody-flows@example.test",
      type: "meeting_reminder",
      payload: { meetingTitle: "x", scheduledAt: new Date().toISOString(), workspaceName: null, meetingUrl: "https://example.test" },
    });

    const rows = await db.select().from(emailLog).where(eq(emailLog.dedupeKey, dedupeKey));
    expect(rows).toHaveLength(1);
    // No RESEND_API_KEY in the test environment -- this exercises the real
    // "provider unavailable" failure path, not a mock, and confirms that
    // failure path never throws into the caller.
    expect(rows[0]?.status).toBe("failed");
  });

  it("a row stuck at pending (simulating a crash between Resend accepting it and this process recording that) gets reclaimed, not left stuck forever", async () => {
    const dedupeKey = `${run}-email-stale-pending`;
    const [row] = await db
      .insert(emailLog)
      .values({
        dedupeKey,
        toEmail: "nobody-flows@example.test",
        type: "meeting_reminder",
        payload: { meetingTitle: "x", scheduledAt: new Date().toISOString(), workspaceName: null, meetingUrl: "https://example.test" },
        status: "pending",
        updatedAt: new Date(Date.now() - 20 * 60 * 1000), // older than STALE_PENDING_MS
      })
      .returning();
    expect(row.status).toBe("pending");

    const { retryFailedEmails } = await import("@/lib/email/resend");
    await retryFailedEmails();

    const [after] = await db.select().from(emailLog).where(eq(emailLog.id, row.id));
    // No RESEND_API_KEY here either, so this resolves to "failed" rather
    // than "sent" -- the point is it moved off "pending" at all.
    expect(after?.status).toBe("failed");
  });
});
