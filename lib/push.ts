import "server-only";
import { eq, sql } from "drizzle-orm";
import { sendNotification, setVapidDetails } from "web-push";

import { db } from "@/lib/db";
import { pushSubscriptions, users } from "@/lib/db/schema";
import { notificationText, notificationUrl, pushCategory, PUSH_DEFAULTS, type PushCategory } from "@/lib/notification-text";

/**
 * Web Push (VAPID). Every push mirrors an in-app notification row that was
 * already written, so the tray is always the fallback: a blocked, expired or
 * unsupported browser loses nothing but the pop-up. The notification id is
 * the push tag, so one event shows once per device even if sent twice.
 *
 * Needs VAPID_PUBLIC_KEY / VAPID_PRIVATE_KEY / VAPID_SUBJECT (and the public
 * key as NEXT_PUBLIC_VAPID_PUBLIC_KEY). Without them push is simply off.
 */

let configured: boolean | null = null;
function ready(): boolean {
  if (configured !== null) return configured;
  const pub = process.env.VAPID_PUBLIC_KEY ?? process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;
  const priv = process.env.VAPID_PRIVATE_KEY;
  const subject = process.env.VAPID_SUBJECT;
  configured = !!(pub && priv && subject);
  if (configured) setVapidDetails(subject!, pub!, priv!);
  return configured;
}

export function pushConfigured(): boolean {
  return ready();
}

export async function pushPreferences(userId: string): Promise<Record<PushCategory, boolean>> {
  const [row] = await db.select({ preferences: users.preferences }).from(users).where(eq(users.id, userId));
  const saved = (row?.preferences?.push ?? {}) as Partial<Record<PushCategory, boolean>>;
  return { ...PUSH_DEFAULTS, ...saved };
}

/** Sends one notification to every browser the user enabled. Never throws. */
export async function pushToUser(userId: string, n: { id?: string; type: string; payload: Record<string, unknown> }): Promise<void> {
  try {
    if (!ready()) return;
    const prefs = await pushPreferences(userId);
    if (!prefs[pushCategory(n.type)]) return;
    const subs = await db.select().from(pushSubscriptions).where(eq(pushSubscriptions.userId, userId));
    if (subs.length === 0) return;

    const body = JSON.stringify({
      title: "Syntra",
      body: notificationText(n.type, n.payload),
      url: notificationUrl(n.type, n.payload) ?? "/dashboard",
      // Same tag for the same thing: a grouped chat notice replaces itself per meeting.
      tag: n.type === "new_message" && typeof n.payload.meetingId === "string" ? `chat:${n.payload.meetingId}` : n.id ?? `${n.type}:${Date.now()}`,
    });

    await Promise.all(
      subs.map(async (s) => {
        try {
          await sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, body, { TTL: 60 * 60, urgency: "normal" });
          await db.update(pushSubscriptions).set({ lastSuccessAt: new Date(), failureCount: 0 }).where(eq(pushSubscriptions.id, s.id));
        } catch (e) {
          const status = (e as { statusCode?: number }).statusCode;
          if (status === 404 || status === 410) {
            // The browser unsubscribed or the subscription expired.
            await db.delete(pushSubscriptions).where(eq(pushSubscriptions.id, s.id));
          } else {
            await db
              .update(pushSubscriptions)
              .set({ failureCount: sql`${pushSubscriptions.failureCount} + 1` })
              .where(eq(pushSubscriptions.id, s.id));
          }
        }
      })
    );
  } catch (e) {
    console.error("push delivery failed", userId, n.type, e);
  }
}

/** Scheduled cleanup: subscriptions that have failed repeatedly are dropped. */
export async function sweepDeadPushSubscriptions(): Promise<{ removed: number }> {
  const rows = await db.delete(pushSubscriptions).where(sql`${pushSubscriptions.failureCount} >= 10`).returning({ id: pushSubscriptions.id });
  return { removed: rows.length };
}

/** Settings "Send a test": one push to one of the user's own devices. Returns whether the push service accepted it. */
export async function pushTestTo(userId: string, endpoint: string): Promise<"sent" | "not_configured" | "unknown_device" | "failed"> {
  if (!ready()) return "not_configured";
  const [s] = await db.select().from(pushSubscriptions).where(eq(pushSubscriptions.endpoint, endpoint));
  if (!s || s.userId !== userId) return "unknown_device";
  try {
    await sendNotification(
      { endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } },
      JSON.stringify({ title: "Syntra", body: "Notifications are working on this device.", url: "/settings#push", tag: `test:${s.id}` }),
      { TTL: 60, urgency: "normal" }
    );
    return "sent";
  } catch (e) {
    const status = (e as { statusCode?: number }).statusCode;
    if (status === 404 || status === 410) await db.delete(pushSubscriptions).where(eq(pushSubscriptions.id, s.id));
    return "failed";
  }
}
