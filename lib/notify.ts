import "server-only";
import { and, eq, ne } from "drizzle-orm";

import { db } from "@/lib/db";
import { notifications, workspaceMembers, type NewNotification } from "@/lib/db/schema";
import { pushToUser } from "@/lib/push";

/**
 * Creating notifications is a server-internal operation. These helpers used
 * to be exported from a "use server" actions file, which made each of them a
 * client-callable endpoint (anyone signed in could notify anyone). They live
 * here, server-only, and are called by the actions, cron and webhooks.
 *
 * Every in-app notification is also offered to web push (lib/push.ts), which
 * applies the user's preferences. Push only follows a row that was actually
 * written, so a deduplicated repeat never pushes twice.
 */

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
  const rows = await db
    .insert(notifications)
    .values(members.map((m) => ({ userId: m.userId, type, payload })))
    .returning({ id: notifications.id, userId: notifications.userId });
  await Promise.all(rows.map((r) => pushToUser(r.userId, { id: r.id, type, payload })));
}

export async function createNotificationFor(userId: string, type: NewNotification["type"], payload: Record<string, unknown>) {
  const [row] = await db.insert(notifications).values({ userId, type, payload }).returning({ id: notifications.id });
  await pushToUser(userId, { id: row?.id, type, payload });
}

/**
 * For system-generated notifications that might otherwise be delivered
 * twice -- a cron run that overlaps the previous one, a retried webhook.
 * `dedupeKey` is unique-indexed, so a repeat call is a safe no-op (and
 * pushes nothing).
 */
export async function createNotificationOnce(userId: string, type: NewNotification["type"], payload: Record<string, unknown>, dedupeKey: string) {
  const rows = await db.insert(notifications).values({ userId, type, payload, dedupeKey }).onConflictDoNothing().returning({ id: notifications.id });
  if (rows.length) await pushToUser(userId, { id: rows[0].id, type, payload });
}
