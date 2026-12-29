import "server-only";
import type { User as ClerkUser } from "@clerk/nextjs/server";
import { isNull, sql } from "drizzle-orm";

import { maybeStartTrial } from "./billing/trial";
import type { Database } from "./db/client";
import { displayNameOf } from "./display-name";
import { users } from "./db/schema";

/**
 * Keeps the local `users` mirror current.
 *
 * Two write paths, same upsert: every server action syncs the signed-in user
 * synchronously first (a brand-new sign-up must have a row before its first
 * action, so this can't wait for a webhook), and Clerk's user.created /
 * user.updated webhooks (app/api/webhooks/clerk) catch profile changes made
 * outside the app. The first time an account appears, its trial
 * eligibility is evaluated (lib/billing/trial.ts).
 */

export type UserProfile = { id: string; name: string; email: string; imageUrl: string | null; createdAt: Date };

export async function upsertUserProfile(db: Pick<Database, "insert">, p: UserProfile) {
  const [row] = await db
    .insert(users)
    .values({ id: p.id, name: p.name, email: p.email, imageUrl: p.imageUrl })
    .onConflictDoUpdate({
      target: users.id,
      set: { name: p.name, email: p.email, imageUrl: p.imageUrl, updatedAt: new Date() },
      // A deleted account stays anonymised, even if a late user.updated arrives.
      setWhere: isNull(users.deletedAt),
    })
    // xmax = 0 only for a freshly inserted row: this is the account's first appearance.
    .returning({ inserted: sql<boolean>`(xmax = 0)` });
  if (row?.inserted) {
    await maybeStartTrial(p.id, p.email, p.createdAt).catch((e) => console.error("trial evaluation failed", p.id, e));
  }
}

export function profileFromClerkUser(clerkUser: ClerkUser): UserProfile {
  return {
    id: clerkUser.id,
    name: displayNameOf(clerkUser),
    email: clerkUser.emailAddresses[0]?.emailAddress ?? `${clerkUser.id}@unknown.invalid`,
    imageUrl: clerkUser.imageUrl ?? null,
    createdAt: new Date(clerkUser.createdAt),
  };
}

export async function upsertUserFromClerk(db: Pick<Database, "insert">, clerkUser: ClerkUser) {
  await upsertUserProfile(db, profileFromClerkUser(clerkUser));
}
