import "server-only";
import { clerkClient, type User as ClerkUser } from "@clerk/nextjs/server";
import { and, eq, isNull, ne, sql } from "drizzle-orm";

import { maybeStartTrial } from "./billing/trial";
import type { Database } from "./db/client";
import { displayNameOf } from "./display-name";
import { users } from "./db/schema";
import { reportError } from "./monitoring";

/**
 * Keeps the local `users` mirror current.
 *
 * Two write paths, same upsert: every server action syncs the signed-in user
 * synchronously first (a brand-new sign-up must have a row before its first
 * action, so this can't wait for a webhook), and Clerk's user.created /
 * user.updated webhooks (app/api/webhooks/clerk) catch profile changes made
 * outside the app. The first time an account appears, its trial
 * eligibility is evaluated (lib/billing/trial.ts).
 *
 * Both only write when something differs from the stored row: this runs on
 * every signed-in request, polling included, and almost none change anything.
 *
 * What arrives is only a sign that something changed, never what gets
 * written. Clerk's webhooks come in any order, and a request can be holding a
 * profile it read before a newer change. So a difference is settled by asking
 * Clerk for the user as they are now, one sync per user at a time: whichever
 * runs last also read last.
 *
 * The email is Clerk's primary address and nothing else (another address on
 * the account may be unverified). When Clerk gives no primary, `email` is
 * null and the stored one is kept.
 *
 * An email belongs to one row (users.email is unique). When another row holds
 * it, Clerk is asked about that account too: if the address isn't its primary
 * any more, that row lets go of it; if it still is, the sync is refused with
 * EmailConflictError and neither row changes.
 */

export type UserProfile = { id: string; name: string; email: string | null; imageUrl: string | null; createdAt: Date; updatedAt: number };

/** What both sources have in common: Clerk's User, and a user webhook mapped to its names. */
export type ClerkProfile = Pick<ClerkUser, "id" | "firstName" | "lastName" | "username" | "primaryEmailAddressId" | "createdAt" | "updatedAt"> & {
  imageUrl: string | null;
  emailAddresses: { id: string; emailAddress: string }[];
};

export class EmailConflictError extends Error {
  constructor(userId: string, holderId: string) {
    super(`the primary email of ${userId} is also the primary email of ${holderId}; not synced`); // ids only: this is logged
    this.name = "EmailConflictError";
  }
}

export const normalizeEmail = (email: string) => email.trim().toLowerCase();

export function primaryEmailOf(u: Pick<ClerkProfile, "primaryEmailAddressId" | "emailAddresses">): string | null {
  const primary = u.emailAddresses.find((e) => e.id === u.primaryEmailAddressId);
  return (primary && normalizeEmail(primary.emailAddress)) || null;
}

/** The addresses this person has proved are theirs: what an invitation may be matched against. */
export function verifiedEmailsOf(u: { emailAddresses: { emailAddress: string; verification: { status: string } | null }[] }): string[] {
  return u.emailAddresses.filter((e) => e.verification?.status === "verified").map((e) => normalizeEmail(e.emailAddress));
}

const orNullIfGone = <T>(p: Promise<T>) =>
  p.catch((e: unknown) => {
    if ((e as { status?: number } | null)?.status === 404) return null;
    throw e;
  });

/** The user as Clerk has them now, or null if the account no longer exists. */
export const fetchClerkUser = async (userId: string) => orNullIfGone((await clerkClient()).users.getUser(userId));

/** Whether Clerk has this person in the workspace's organisation now. */
export async function isClerkMember(userId: string, workspaceId: string): Promise<boolean> {
  const list = await orNullIfGone((await clerkClient()).users.getOrganizationMembershipList({ userId, limit: 100 }));
  return !!list?.data.some((m) => m.organization.id === workspaceId);
}

const placeholderEmail = (userId: string) => `${userId}@unknown.invalid`;
const lockUser = (tx: Pick<Database, "execute">, userId: string) => tx.execute(sql`SELECT pg_advisory_xact_lock(hashtextextended(${`user:${userId}`}, 0))`);

const isCurrent = (stored: { name: string; email: string; imageUrl: string | null } | undefined, p: UserProfile) =>
  !!stored && stored.name === p.name && (!p.email || stored.email === p.email) && stored.imageUrl === p.imageUrl;

const storedProfile = async (db: Pick<Database, "select">, userId: string) =>
  (await db.select({ name: users.name, email: users.email, imageUrl: users.imageUrl }).from(users).where(eq(users.id, userId)))[0];

/** Unique violation on users.email: another account took the address between our check and our write. */
function isEmailTaken(e: unknown): boolean {
  const pg = ((e as { cause?: unknown } | null)?.cause ?? e) as { code?: string; constraint_name?: string } | null;
  return pg?.code === "23505" && !!pg.constraint_name?.includes("email");
}

/** Writes the user as Clerk has them now. Returns the row in the way if another account holds their email. */
async function writeCurrent(db: Database, userId: string, atLeast: number): Promise<{ holderId: string; email: string } | null> {
  const created = await db.transaction(async (tx) => {
    await lockUser(tx, userId);
    const clerkUser = await fetchClerkUser(userId);
    if (!clerkUser) return null; // deleted: user.deleted does the rest
    if (clerkUser.updatedAt < atLeast) throw new Error(`Clerk's API is behind the change that triggered this sync (${userId})`);
    const p = profileFromClerkUser(clerkUser);
    if (isCurrent(await storedProfile(tx, userId), p)) return null;

    if (p.email) {
      const [holder] = await tx.select({ id: users.id }).from(users).where(and(sql`lower(${users.email}) = ${p.email}`, ne(users.id, userId)));
      if (holder) return { holderId: holder.id, email: p.email };
    }
    const [row] = await tx
      .insert(users)
      .values({ id: p.id, name: p.name, email: p.email ?? placeholderEmail(p.id), imageUrl: p.imageUrl })
      .onConflictDoUpdate({
        target: users.id,
        set: { name: p.name, ...(p.email && { email: p.email }), imageUrl: p.imageUrl, updatedAt: new Date() },
        // A deleted account stays anonymised, even if a late user.updated arrives.
        setWhere: isNull(users.deletedAt),
      })
      // xmax = 0 only for a freshly inserted row: this is the account's first appearance.
      .returning({ inserted: sql<boolean>`(xmax = 0)` });
    return row?.inserted ? p : null;
  });
  if (created && "holderId" in created) return created;
  if (created) await maybeStartTrial(created.id, created.email, created.createdAt).catch((e) => console.error("trial evaluation failed", created.id, e));
  return null;
}

/** Takes the address off a row whose account, according to Clerk, no longer has it as primary. False if it still does. */
async function releaseEmail(db: Database, holderId: string, email: string): Promise<boolean> {
  return db.transaction(async (tx) => {
    await lockUser(tx, holderId);
    const holder = await fetchClerkUser(holderId);
    if (holder && primaryEmailOf(holder) === email) return false;
    await tx
      .update(users)
      .set({ email: placeholderEmail(holderId), updatedAt: new Date() })
      .where(and(eq(users.id, holderId), sql`lower(${users.email}) = ${email}`));
    return true;
  });
}

async function syncFromClerk(db: Database, userId: string, atLeast = 0): Promise<void> {
  const released: string[] = [];
  for (let attempt = 1; ; attempt++) {
    try {
      const taken = await writeCurrent(db, userId, atLeast);
      if (!taken) break;
      // Never while holding our own lock: two accounts swapping addresses would wait for each other.
      if (attempt > 3 || !(await releaseEmail(db, taken.holderId, taken.email))) throw new EmailConflictError(userId, taken.holderId);
      released.push(taken.holderId);
    } catch (e) {
      if (attempt > 3 || !isEmailTaken(e)) throw e;
    }
  }
  // Give whoever let go of it their own current address.
  for (const id of released) await syncFromClerk(db, id).catch((e) => reportError(e, { source: "server", extra: { userId: id } }));
}

export async function upsertUserProfile(db: Database, p: UserProfile) {
  if (isCurrent(await storedProfile(db, p.id), p)) return;
  await syncFromClerk(db, p.id, p.updatedAt);
}

export function profileFromClerkUser(clerkUser: ClerkProfile): UserProfile {
  const email = primaryEmailOf(clerkUser);
  return {
    id: clerkUser.id,
    name: displayNameOf({ ...clerkUser, primaryEmailAddress: email ? { emailAddress: email } : null }),
    email,
    imageUrl: clerkUser.imageUrl ?? null,
    createdAt: new Date(clerkUser.createdAt),
    updatedAt: clerkUser.updatedAt,
  };
}

/**
 * The signed-in user's own sync. If it can't be completed (Clerk unreachable,
 * their email still held by another account) they carry on with the details
 * already stored, and the next request tries again. Without a stored row
 * there is nothing to carry on with, so it fails.
 */
export async function upsertUserFromClerk(db: Database, clerkUser: ClerkUser) {
  try {
    await upsertUserProfile(db, profileFromClerkUser(clerkUser));
  } catch (e) {
    await reportError(e, { source: "server", extra: { userId: clerkUser.id } });
    if (!(await storedProfile(db, clerkUser.id))) throw e;
  }
}
