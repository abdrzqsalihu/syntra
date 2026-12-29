import "server-only";
import { createHash } from "crypto";
import { and, eq, gt, isNotNull, isNull, lt } from "drizzle-orm";

import { db } from "@/lib/db";
import { trialClaims, users } from "@/lib/db/schema";

import { TRIAL } from "./plans";

/**
 * The seven-day trial. No card, no billing agreement: it is only a date on
 * the user row that entitlements read (lib/billing/entitlements.ts). When it
 * passes, the account is simply on Free again; nothing is deleted.
 *
 * Eligibility, all server-side:
 *  - the Clerk account was created at or after TRIAL_ELIGIBLE_FROM (launch);
 *  - its email has never had a trial. Claims are kept as a hash of the
 *    normalised email in trial_claims, which survives account deletion, so
 *    deleting and re-creating the account (or using a +tag / Gmail-dot
 *    variant of the same inbox) doesn't reset it.
 */

const DAY = 24 * 60 * 60 * 1000;

export function normaliseEmail(email: string): string {
  const [rawLocal, rawDomain = ""] = email.trim().toLowerCase().split("@");
  const domain = rawDomain === "googlemail.com" ? "gmail.com" : rawDomain;
  let local = rawLocal.split("+")[0];
  if (domain === "gmail.com") local = local.replace(/\./g, "");
  return `${local}@${domain}`;
}

export function trialEmailHash(email: string): string {
  return createHash("sha256").update(`syntra-trial-v1:${normaliseEmail(email)}`).digest("hex");
}

/** Called when an account first appears (sign-up sync and Clerk's user.created). Idempotent. */
export async function maybeStartTrial(userId: string, email: string | null | undefined, accountCreatedAt: Date): Promise<boolean> {
  const eligibleFrom = TRIAL.eligibleFrom();
  if (!eligibleFrom || !email || accountCreatedAt.getTime() < eligibleFrom.getTime()) return false;
  if (email.endsWith(".invalid")) return false;

  const [u] = await db.select({ trialStartedAt: users.trialStartedAt }).from(users).where(eq(users.id, userId));
  if (!u || u.trialStartedAt) return false;

  const claimed = await db
    .insert(trialClaims)
    .values({ emailHash: trialEmailHash(email) })
    .onConflictDoNothing()
    .returning({ h: trialClaims.emailHash });
  if (claimed.length === 0) return false; // this inbox already had its trial

  const endsAt = new Date(accountCreatedAt.getTime() + TRIAL.days * DAY);
  await db
    .update(users)
    .set({ trialStartedAt: accountCreatedAt, trialEndsAt: endsAt })
    .where(and(eq(users.id, userId), isNull(users.trialStartedAt)));
  return true;
}

/** Admin: give an account a trial (or more trial) of `days` from now, or from its current end if later. */
export async function grantTrialDays(userId: string, days: number): Promise<Date> {
  const [u] = await db.select({ email: users.email, trialStartedAt: users.trialStartedAt, trialEndsAt: users.trialEndsAt }).from(users).where(eq(users.id, userId));
  if (!u) throw new Error("User not found");
  const base = Math.max(Date.now(), u.trialEndsAt?.getTime() ?? 0);
  const endsAt = new Date(base + Math.max(1, Math.min(90, days)) * DAY);
  await db
    .update(users)
    .set({ trialStartedAt: u.trialStartedAt ?? new Date(), trialEndsAt: endsAt })
    .where(eq(users.id, userId));
  await db.insert(trialClaims).values({ emailHash: trialEmailHash(u.email) }).onConflictDoNothing();
  return endsAt;
}

/** Admin: end a trial now. */
export async function endTrial(userId: string): Promise<void> {
  await db.update(users).set({ trialEndsAt: new Date() }).where(and(eq(users.id, userId), isNotNull(users.trialEndsAt)));
}

/** Accounts whose trial ends within the next `withinMs` (for the "trial ending" notice). */
export async function trialsEndingSoon(withinMs = 2 * DAY) {
  const now = new Date();
  return db
    .select({ id: users.id, email: users.email, name: users.name, trialEndsAt: users.trialEndsAt })
    .from(users)
    .where(and(isNull(users.deletedAt), gt(users.trialEndsAt, now), lt(users.trialEndsAt, new Date(now.getTime() + withinMs))));
}
