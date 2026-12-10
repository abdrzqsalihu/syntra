import "server-only";
import type { User as ClerkUser } from "@clerk/nextjs/server";

import type { Database } from "./db/client";
import { users } from "./db/schema";

/**
 * Keeps the local `users` mirror current for the signed-in Clerk user.
 *
 * The Technical Specification describes this as written from Clerk's
 * `user.*` webhooks. In practice a brand-new sign-up must have a `users` row
 * *before* they can create a workspace (workspaces.created_by is a foreign
 * key to it) -- waiting on a webhook here would race the user's first
 * action. So every workspace-related server action calls this synchronously
 * first; the future Clerk webhook (same upsert, idempotent) becomes a
 * reconciliation safety net for profile edits made outside the app, not the
 * only write path -- the same pattern already used for Stream.
 */
export async function upsertUserFromClerk(db: Pick<Database, "insert">, clerkUser: ClerkUser) {
  const name =
    [clerkUser.firstName, clerkUser.lastName].filter(Boolean).join(" ") ||
    clerkUser.username ||
    clerkUser.id;
  const email = clerkUser.emailAddresses[0]?.emailAddress ?? `${clerkUser.id}@unknown.invalid`;

  await db
    .insert(users)
    .values({ id: clerkUser.id, name, email, imageUrl: clerkUser.imageUrl })
    .onConflictDoUpdate({
      target: users.id,
      set: { name, email, imageUrl: clerkUser.imageUrl, updatedAt: new Date() },
    });
}
