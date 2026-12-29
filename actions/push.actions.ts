"use server";

import { auth } from "@clerk/nextjs/server";
import { and, eq } from "drizzle-orm";
import { headers } from "next/headers";
import { z } from "zod";

import { db } from "@/lib/db";
import { pushSubscriptions, users } from "@/lib/db/schema";
import { PUSH_DEFAULTS, type PushCategory } from "@/lib/notification-text";
import { pushConfigured, pushPreferences, pushTestTo } from "@/lib/push";

async function requireUserId() {
  const { userId } = await auth();
  if (!userId) throw new Error("You need to be signed in");
  return userId;
}

const subscriptionSchema = z.object({
  endpoint: z.string().url().max(2048).startsWith("https://"),
  keys: z.object({ p256dh: z.string().min(10).max(512), auth: z.string().min(8).max(256) }),
});

export type PushSettings = { configured: boolean; publicKey: string | null; preferences: Record<PushCategory, boolean>; devices: number };

export async function getPushSettings(): Promise<PushSettings> {
  const userId = await requireUserId();
  const devices = await db.select({ id: pushSubscriptions.id }).from(pushSubscriptions).where(eq(pushSubscriptions.userId, userId));
  return {
    configured: pushConfigured(),
    publicKey: process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY ?? null,
    preferences: await pushPreferences(userId),
    devices: devices.length,
  };
}

/** Registers this browser. An endpoint is unique: re-subscribing moves it to the current user. */
export async function savePushSubscription(input: unknown): Promise<void> {
  const userId = await requireUserId();
  const sub = subscriptionSchema.parse(input);
  const ua = (await headers()).get("user-agent")?.slice(0, 300) ?? null;
  await db
    .insert(pushSubscriptions)
    .values({ userId, endpoint: sub.endpoint, p256dh: sub.keys.p256dh, auth: sub.keys.auth, userAgent: ua })
    .onConflictDoUpdate({
      target: pushSubscriptions.endpoint,
      set: { userId, p256dh: sub.keys.p256dh, auth: sub.keys.auth, userAgent: ua, failureCount: 0 },
    });
}

export async function removePushSubscription(endpoint: string): Promise<void> {
  const userId = await requireUserId();
  await db.delete(pushSubscriptions).where(and(eq(pushSubscriptions.userId, userId), eq(pushSubscriptions.endpoint, endpoint)));
}

export async function setPushCategory(category: PushCategory, enabled: boolean): Promise<void> {
  const userId = await requireUserId();
  if (!(category in PUSH_DEFAULTS)) throw new Error("Unknown category");
  const [row] = await db.select({ preferences: users.preferences }).from(users).where(eq(users.id, userId));
  const prefs = row?.preferences ?? {};
  const push = { ...((prefs.push as Record<string, boolean> | undefined) ?? {}), [category]: enabled };
  await db.update(users).set({ preferences: { ...prefs, push }, updatedAt: new Date() }).where(eq(users.id, userId));
}

/** Sends a test notification to this browser (identified by its push endpoint). */
export async function sendTestPush(endpoint: string): Promise<"sent" | "not_configured" | "unknown_device" | "failed"> {
  const userId = await requireUserId();
  return pushTestTo(userId, z.string().url().max(2048).parse(endpoint));
}
