import "server-only";
import { auth } from "@clerk/nextjs/server";
import { notFound } from "next/navigation";

import { db } from "@/lib/db";
import { adminActions } from "@/lib/db/schema";

/**
 * Platform administration (Syntra staff, not workspace admins). Access is an
 * explicit allowlist of Clerk user ids in ADMIN_USER_IDS (comma-separated),
 * checked on the server for every admin page and action; anyone else gets
 * a 404, so the area's existence isn't revealed. Admin tools see accounts,
 * workspaces, plans, usage counts and delivery failures. They never read
 * meeting notes, chat or recordings.
 */
export function adminIds(): Set<string> {
  return new Set(
    (process.env.ADMIN_USER_IDS ?? "")
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean)
  );
}

export function isPlatformAdmin(userId: string | null | undefined): boolean {
  return !!userId && adminIds().has(userId);
}

export async function requirePlatformAdmin(): Promise<string> {
  const { userId } = await auth();
  if (!isPlatformAdmin(userId)) notFound();
  return userId!;
}

/** Every admin change is recorded with who did it. */
export async function recordAdminAction(adminId: string, action: string, targetType: string, targetId: string, metadata: Record<string, unknown> = {}) {
  await db.insert(adminActions).values({ adminId, action, targetType, targetId, metadata });
}
