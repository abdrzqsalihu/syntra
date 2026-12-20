"use server";

import { currentUser } from "@clerk/nextjs/server";
import { and, desc, eq, gt, isNull } from "drizzle-orm";

import { upsertUserFromClerk } from "@/lib/clerk-sync";
import { db } from "@/lib/db";
import { notifications } from "@/lib/db/schema";

async function requireUser() {
  const u = await currentUser();
  if (!u) throw new Error("You need to be signed in");
  await upsertUserFromClerk(db, u);
  return u;
}

// Creating notifications is server-internal: see lib/notify.ts (never export identity-taking writers from a "use server" file).

export async function listMyNotifications(): Promise<
  { id: string; type: string; payload: Record<string, unknown>; readAt: Date | null; createdAt: Date }[]
> {
  const user = await requireUser();
  // Newest first. (Ordering ascending then limiting returned the *oldest* 50.)
  return db.select().from(notifications).where(eq(notifications.userId, user.id)).orderBy(desc(notifications.createdAt)).limit(50);
}

/** Unread notifications that arrived (or were updated, for grouped chat messages) after `since` -- drives live toasts. */
export async function listUnreadSince(
  since: string
): Promise<{ id: string; type: string; payload: Record<string, unknown>; createdAt: Date }[]> {
  const user = await requireUser();
  const at = new Date(since);
  if (Number.isNaN(at.getTime())) return [];
  return db
    .select({ id: notifications.id, type: notifications.type, payload: notifications.payload, createdAt: notifications.createdAt })
    .from(notifications)
    .where(and(eq(notifications.userId, user.id), isNull(notifications.readAt), gt(notifications.createdAt, at)))
    .orderBy(desc(notifications.createdAt))
    .limit(10);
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
