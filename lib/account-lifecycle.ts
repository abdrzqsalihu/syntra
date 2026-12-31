import "server-only";
import { clerkClient } from "@clerk/nextjs/server";
import { and, asc, eq, gt, inArray, isNotNull, isNull, lt, or, sql } from "drizzle-orm";

import { cancelImmediately } from "@/lib/billing/bachs";
import { subscriptionIsLive } from "@/lib/billing/entitlements";
import { LIFECYCLE } from "@/lib/billing/plans";
import { revokeCalendarConnection } from "@/lib/calendar/connections";
import { syncMeetingInvitations } from "@/lib/calendar/sync";
import { db } from "@/lib/db";
import {
  auditLog,
  calendarConnections,
  calendarEvents,
  emailLog,
  guests,
  invitations,
  meetingInvitees,
  meetingParticipants,
  meetings,
  messages,
  notes,
  notifications,
  processedWebhookEvents,
  pushSubscriptions,
  recordings,
  subscriptions,
  tasks,
  users,
  workspaceMembers,
  workspaces,
} from "@/lib/db/schema";
import { deleteRecordingFiles } from "@/lib/recording-files";
import { stopRecordingIn } from "@/lib/recordings";

/**
 * What deleting things in Syntra actually does. Policy (also stated in the
 * Privacy Policy, app/(marketing)/privacy):
 *
 * Account deleted (Clerk user.deleted, from the profile's "Delete account"):
 *  - personal meetings and everything on them (notes, tasks, chat,
 *    attendance, invitees, recordings at Stream) are deleted;
 *  - workspaces they own pass to the longest-standing admin, else member;
 *    a workspace with nobody else in it is deleted (30-day purge below);
 *  - their memberships, notifications, push subscriptions and calendar
 *    connections are removed; a personal Pro subscription is cancelled now;
 *  - what they contributed to *other people's* workspaces (notes, tasks,
 *    chat) stays with that workspace, shown as "Deleted user";
 *  - the users row becomes an anonymised tombstone (no name, email or
 *    photo) so those references keep working. The trial claim (an email
 *    hash) is kept, so re-creating the account doesn't reset the trial.
 *
 * Workspace deleted by its owner: soft-deleted immediately (no one can open
 * it; Team billing cancelled), restorable for 30 days, then purged with all
 * its meetings, notes, tasks, chat, recordings and the Clerk organisation.
 */

const DAY = 24 * 60 * 60 * 1000;

/**
 * Upcoming meetings that are about to disappear are cancelled first, so
 * invitees get the cancellation (calendar update or .ics email) instead of
 * a meeting that silently stops existing.
 */
async function cancelUpcomingMeetings(where: ReturnType<typeof eq>) {
  const upcoming = await db
    .update(meetings)
    .set({ cancelledAt: new Date(), calendarSequence: sql`${meetings.calendarSequence} + 1` })
    .where(and(where, isNull(meetings.cancelledAt), isNull(meetings.startedAt), gt(meetings.scheduledAt, new Date())))
    .returning({ id: meetings.id });
  for (const { id } of upcoming) {
    await syncMeetingInvitations(id, "cancel").catch((e) => console.error("cancellation notice failed", id, e));
  }
  return upcoming.length;
}

async function deleteMeetingsCompletely(meetingIds: string[]) {
  if (meetingIds.length === 0) return;
  for (const id of meetingIds) {
    // The usage ledger (recording_usage) is left alone: deleting a meeting doesn't give its recorded time back.
    await stopRecordingIn(id, "meeting_deleted").catch((e) => console.error("stopping a recording failed", id, e));
    await deleteRecordingFiles(id).catch((e) => console.error("recording file deletion failed", id, e));
  }
  await db.transaction(async (tx) => {
    await tx.delete(calendarEvents).where(inArray(calendarEvents.meetingId, meetingIds));
    await tx.delete(meetingInvitees).where(inArray(meetingInvitees.meetingId, meetingIds));
    await tx.delete(messages).where(inArray(messages.meetingId, meetingIds));
    await tx.delete(notes).where(inArray(notes.meetingId, meetingIds));
    await tx.delete(tasks).where(inArray(tasks.meetingId, meetingIds));
    await tx.delete(meetingParticipants).where(inArray(meetingParticipants.meetingId, meetingIds));
    await tx.delete(recordings).where(inArray(recordings.meetingId, meetingIds));
    // Cancellation notices stay (they make sense on their own) but lose the
    // link to the meeting that no longer exists; everything else about it goes.
    await tx
      .update(notifications)
      .set({ payload: sql`${notifications.payload} - 'meetingId'` })
      .where(and(eq(notifications.type, "meeting_cancelled"), inArray(sql`${notifications.payload}->>'meetingId'`, meetingIds)));
    await tx.delete(notifications).where(inArray(sql`${notifications.payload}->>'meetingId'`, meetingIds));
    await tx.delete(meetings).where(inArray(meetings.id, meetingIds));
  });
}

async function cancelLiveSubscriptions(ownerType: "user" | "workspace", ownerId: string) {
  const subs = await db.select().from(subscriptions).where(and(eq(subscriptions.ownerType, ownerType), eq(subscriptions.ownerId, ownerId)));
  // Prepaid (naira) periods have nothing to cancel at Bachs; they simply lapse.
  for (const s of subs.filter((x) => subscriptionIsLive(x) && x.status !== "canceled" && x.provider === "bachs")) {
    await cancelImmediately(s.providerSubscriptionId).catch((e) => console.error("subscription cancel failed", s.id, e));
  }
}

/** Clerk user.deleted. Idempotent: a second call finds the tombstone and stops. */
export async function purgeDeletedUser(userId: string): Promise<void> {
  const [user] = await db.select().from(users).where(eq(users.id, userId));
  if (!user || user.deletedAt) return;

  // 1. Workspaces they own: hand over, or delete when nobody else is there.
  const owned = await db
    .select({ workspaceId: workspaceMembers.workspaceId })
    .from(workspaceMembers)
    .where(and(eq(workspaceMembers.userId, userId), eq(workspaceMembers.role, "owner")));
  for (const { workspaceId } of owned) {
    const others = await db
      .select()
      .from(workspaceMembers)
      .where(and(eq(workspaceMembers.workspaceId, workspaceId), sql`${workspaceMembers.userId} <> ${userId}`))
      .orderBy(sql`CASE ${workspaceMembers.role} WHEN 'admin' THEN 0 ELSE 1 END`, asc(workspaceMembers.joinedAt));
    if (others[0]) {
      await db.transaction(async (tx) => {
        await tx.update(workspaceMembers).set({ role: "owner" }).where(and(eq(workspaceMembers.workspaceId, workspaceId), eq(workspaceMembers.userId, others[0].userId)));
        await tx.update(workspaces).set({ createdBy: others[0].userId }).where(eq(workspaces.id, workspaceId));
        await tx.insert(auditLog).values({
          workspaceId,
          actorId: null,
          action: "workspace.ownerTransferred",
          targetType: "workspace_member",
          targetId: others[0].userId,
          metadata: { reason: "previous owner deleted their account" },
        });
      });
    } else {
      await softDeleteWorkspace(workspaceId, null);
    }
  }

  // 2. Personal meetings and their content. Invitees hear about upcoming
  // ones while the calendar connection still exists.
  await cancelUpcomingMeetings(and(eq(meetings.createdBy, userId), isNull(meetings.workspaceId))!);
  const personal = await db.select({ id: meetings.id }).from(meetings).where(and(eq(meetings.createdBy, userId), isNull(meetings.workspaceId)));
  await deleteMeetingsCompletely(personal.map((m) => m.id));

  // 3. External links.
  await cancelLiveSubscriptions("user", userId);
  const conns = await db.select().from(calendarConnections).where(eq(calendarConnections.userId, userId));
  for (const c of conns) await revokeCalendarConnection(c).catch(() => {});

  // 4. Their own records, then the tombstone.
  await db.transaction(async (tx) => {
    await tx.delete(workspaceMembers).where(eq(workspaceMembers.userId, userId));
    await tx.delete(notifications).where(eq(notifications.userId, userId));
    await tx.delete(pushSubscriptions).where(eq(pushSubscriptions.userId, userId));
    await tx.delete(calendarConnections).where(eq(calendarConnections.userId, userId));
    await tx.update(meetingInvitees).set({ userId: null }).where(eq(meetingInvitees.userId, userId));
    await tx.update(messages).set({ authorName: "Deleted user" }).where(eq(messages.authorId, userId));
    await tx.update(guests).set({ claimedByUserId: null }).where(eq(guests.claimedByUserId, userId));
    await tx
      .update(users)
      .set({ name: "Deleted user", email: `deleted+${userId}@deleted.invalid`, imageUrl: null, preferences: {}, deletedAt: new Date(), updatedAt: new Date() })
      .where(eq(users.id, userId));
  });
}

/**
 * Soft delete: hidden and inaccessible at once (getWorkspaceMembership
 * excludes it), Team billing stopped, purged after LIFECYCLE.workspacePurgeDays.
 */
export async function softDeleteWorkspace(workspaceId: string, actorId: string | null): Promise<void> {
  const deleted = await db
    .update(workspaces)
    .set({ deletedAt: new Date() })
    .where(and(eq(workspaces.id, workspaceId), isNull(workspaces.deletedAt)))
    .returning({ id: workspaces.id });
  if (deleted.length) await cancelUpcomingMeetings(eq(meetings.workspaceId, workspaceId));
  await cancelLiveSubscriptions("workspace", workspaceId);
  if (actorId === null) {
    await db.insert(auditLog).values({ workspaceId, actorId: null, action: "workspace.delete", targetType: "workspace", targetId: workspaceId, metadata: { reason: "owner account deleted" } });
  }
}

/** Undo a soft delete inside the purge window. */
export async function restoreWorkspace(workspaceId: string): Promise<boolean> {
  const rows = await db
    .update(workspaces)
    .set({ deletedAt: null })
    .where(and(eq(workspaces.id, workspaceId), isNotNull(workspaces.deletedAt), sql`${workspaces.deletedAt} > now() - make_interval(days => ${LIFECYCLE.workspacePurgeDays})`))
    .returning({ id: workspaces.id });
  return rows.length > 0;
}

/** Permanently removes one workspace and everything in it. */
export async function purgeWorkspace(workspaceId: string): Promise<void> {
  const ms = await db.select({ id: meetings.id }).from(meetings).where(eq(meetings.workspaceId, workspaceId));
  await deleteMeetingsCompletely(ms.map((m) => m.id));
  try {
    const clerk = await clerkClient();
    await clerk.organizations.deleteOrganization(workspaceId);
  } catch (e) {
    const status = (e as { status?: number }).status;
    if (status !== 404) throw e; // try again next run unless it's already gone
  }
  await db.transaction(async (tx) => {
    await tx.delete(tasks).where(eq(tasks.workspaceId, workspaceId));
    await tx.delete(notes).where(eq(notes.workspaceId, workspaceId));
    await tx.delete(invitations).where(eq(invitations.workspaceId, workspaceId));
    await tx.delete(workspaceMembers).where(eq(workspaceMembers.workspaceId, workspaceId));
    await tx.delete(auditLog).where(eq(auditLog.workspaceId, workspaceId));
    await tx.delete(notifications).where(sql`${notifications.payload}->>'workspaceId' = ${workspaceId}`);
    await tx.delete(workspaces).where(eq(workspaces.id, workspaceId));
  });
}

/** Scheduled: purge workspaces past their window, and trim operational tables. */
export async function runLifecycleSweep(): Promise<{ workspacesPurged: number; trimmed: number }> {
  const due = await db
    .select({ id: workspaces.id })
    .from(workspaces)
    .where(and(isNotNull(workspaces.deletedAt), lt(workspaces.deletedAt, new Date(Date.now() - LIFECYCLE.workspacePurgeDays * DAY))))
    .limit(5);
  let workspacesPurged = 0;
  for (const w of due) {
    try {
      await purgeWorkspace(w.id);
      workspacesPurged++;
    } catch (e) {
      console.error("workspace purge failed", w.id, e);
    }
  }

  const now = Date.now();
  const a = await db
    .delete(notifications)
    .where(and(isNotNull(notifications.readAt), lt(notifications.readAt, new Date(now - LIFECYCLE.readNotificationRetentionDays * DAY))))
    .returning({ id: notifications.id });
  const b = await db
    .delete(processedWebhookEvents)
    .where(and(isNotNull(processedWebhookEvents.processedAt), lt(processedWebhookEvents.processedAt, new Date(now - LIFECYCLE.processedWebhookRetentionDays * DAY))))
    .returning({ id: processedWebhookEvents.id });
  const c = await db
    .delete(emailLog)
    .where(and(or(eq(emailLog.status, "sent"), eq(emailLog.status, "failed")), lt(emailLog.updatedAt, new Date(now - LIFECYCLE.emailLogRetentionDays * DAY))))
    .returning({ id: emailLog.id });
  return { workspacesPurged, trimmed: a.length + b.length + c.length };
}
