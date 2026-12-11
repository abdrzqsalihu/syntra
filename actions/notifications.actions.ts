"use server";

import { currentUser } from "@clerk/nextjs/server";
import { and, eq, isNull, ne } from "drizzle-orm";

import { upsertUserFromClerk } from "@/lib/clerk-sync";
import { db } from "@/lib/db";
import { notifications, workspaceMembers, type NewNotification } from "@/lib/db/schema";

async function requireUser() {
  const u = await currentUser();
  if (!u) throw new Error("You need to be signed in");
  await upsertUserFromClerk(db, u);
  return u;
}

/** Internal helper other actions call -- not exposed as a client-callable server action by itself. */
export async function createNotificationsForOtherMembers(
  workspaceId: string,
  excludeUserId: string,
  type: NewNotification["type"],
  payload: Record<string, unknown>
) {
  const members = await db
    .select({ userId: workspaceMembers.userId })
    .from(workspaceMembers)
    .where(and(eq(workspaceMembers.workspaceId, workspaceId), ne(workspaceMembers.userId, excludeUserId)));

  if (members.length === 0) return;
  await db.insert(notifications).values(members.map((m) => ({ userId: m.userId, type, payload })));
}

export async function createNotificationFor(userId: string, type: NewNotification["type"], payload: Record<string, unknown>) {
  await db.insert(notifications).values({ userId, type, payload });
}

/**
 * For system-generated notifications that might otherwise be delivered
 * twice -- a cron run that overlaps the previous one, a retried webhook.
 * `dedupeKey` is unique-indexed, so a repeat call is a safe no-op.
 */
export async function createNotificationOnce(
  userId: string,
  type: NewNotification["type"],
  payload: Record<string, unknown>,
  dedupeKey: string
) {
  await db.insert(notifications).values({ userId, type, payload, dedupeKey }).onConflictDoNothing();
}

export async function listMyNotifications(): Promise<
  { id: string; type: string; payload: Record<string, unknown>; readAt: Date | null; createdAt: Date }[]
> {
  const user = await requireUser();
  return db
    .select()
    .from(notifications)
    .where(eq(notifications.userId, user.id))
    .orderBy(notifications.createdAt)
    .limit(50)
    .then((rows) => rows.reverse());
}

export async function getUnreadNotificationCount(): Promise<number> {
  const user = await requireUser();
  const rows = await db
    .select({ id: notifications.id })
    .from(notifications)
    .where(and(eq(notifications.userId, user.id), isNull(notifications.readAt)));
  return rows.length;
}

export async function markNotificationRead(notificationId: string): Promise<void> {
  const user = await requireUser();
  await db
    .update(notifications)
    .set({ readAt: new Date() })
    .where(and(eq(notifications.id, notificationId), eq(notifications.userId, user.id)));
}

export async function markAllNotificationsRead(): Promise<void> {
  const user = await requireUser();
  await db
    .update(notifications)
    .set({ readAt: new Date() })
    .where(and(eq(notifications.userId, user.id), isNull(notifications.readAt)));
}
