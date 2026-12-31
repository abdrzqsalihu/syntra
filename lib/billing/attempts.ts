import "server-only";
import { randomUUID } from "node:crypto";
import { and, desc, eq, gt, inArray, isNotNull, ne, sql } from "drizzle-orm";

import { db } from "@/lib/db";
import type { Database } from "@/lib/db/client";
import { checkoutAttempts, type CheckoutAttempt } from "@/lib/db/schema";

import { BillingProviderError, checkoutCompleted } from "./bachs";
import type { BillingOwner } from "./entitlements";

/**
 * One row per time someone sets off for Bachs' checkout. Its id is the
 * payment reference and the idempotency key, both of which Bachs accepts once
 * only, for good: a reference stays taken after its checkout is cancelled or
 * expires. So a new attempt is always a new row, and no earlier one can stand
 * in its way.
 *
 *   starting    written before Bachs is asked
 *   open        Bachs made the checkout; the customer has its URL
 *   cancelled   the customer came back without paying
 *   superseded  a newer attempt for the same thing was started
 *   failed      Bachs refused to make it, or a payment on it was declined
 *   expired     Bachs closed it unpaid
 *   completed   paid
 *
 * Only `completed` is final. Bachs can't close a checkout early, and a bank
 * transfer can land after it expires, so a payment on any earlier attempt
 * still counts (lib/billing/bachs-events.ts).
 */

type Tx = Pick<Database, "select" | "update">;
export type Purchase = Pick<CheckoutAttempt, "kind" | "plan" | "interval" | "seats" | "currency" | "amount">;

/** Two requests this close together are one click, or two tabs at once, and share a checkout. */
const SAME_CLICK_MS = 10_000;
/** Longer than the Bachs request may take (lib/billing/bachs.ts); past this, the request making the checkout has died. */
const STARTING_MS = 20_000;
const PENDING = ["starting", "open"] as const;

const RETRY = "Checkout couldn't be started. Try again in a moment.";
const ownedBy = (o: BillingOwner) => and(eq(checkoutAttempts.ownerType, o.type), eq(checkoutAttempts.ownerId, o.id));

/** Requests for one owner take turns, so two at once can't both start a checkout for the same thing. */
async function begin(owner: BillingOwner, requestedBy: string, p: Purchase): Promise<{ attempt: CheckoutAttempt; joined: boolean }> {
  return db.transaction(async (tx) => {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtextextended(${`checkout:${owner.type}:${owner.id}`}, 0))`);
    const now = new Date(); // after any wait
    const current = and(ownedBy(owner), eq(checkoutAttempts.kind, p.kind), inArray(checkoutAttempts.status, [...PENDING]));
    const [last] = await tx.select().from(checkoutAttempts).where(current).orderBy(desc(checkoutAttempts.createdAt)).limit(1);
    const same =
      last?.requestedBy === requestedBy &&
      last.plan === p.plan &&
      last.interval === p.interval &&
      last.seats === p.seats &&
      last.currency === p.currency &&
      last.amount === p.amount;
    if (same && now.getTime() - last.createdAt.getTime() < (last.status === "starting" ? STARTING_MS : SAME_CLICK_MS)) return { attempt: last, joined: true };

    await tx.update(checkoutAttempts).set({ status: "superseded", checkoutUrl: null, updatedAt: now }).where(current);
    const [attempt] = await tx
      .insert(checkoutAttempts)
      .values({ id: randomUUID(), ownerType: owner.type, ownerId: owner.id, requestedBy, ...p, createdAt: now, updatedAt: now })
      .returning();
    return { attempt, joined: false };
  });
}

/** The URL another request is fetching for this attempt. */
async function urlOf(id: string): Promise<string> {
  for (const until = Date.now() + STARTING_MS; Date.now() < until; await new Promise((r) => setTimeout(r, 300))) {
    const [a] = await db.select().from(checkoutAttempts).where(eq(checkoutAttempts.id, id));
    if (a?.checkoutUrl) return a.checkoutUrl;
    if (a?.status !== "starting") break;
  }
  throw new BillingProviderError(RETRY, 503);
}

/**
 * Starts an attempt and returns the checkout URL. `create` asks Bachs, using
 * the attempt's id as reference. If that fails, or this process dies before
 * the answer is saved, the customer never got a URL to pay on, and trying
 * again starts a new attempt.
 */
export async function openCheckout(
  owner: BillingOwner,
  requestedBy: string,
  purchase: Purchase,
  create: (attemptId: string) => Promise<{ checkoutId: string; url: string; expiresAt: Date | null }>
): Promise<string> {
  const { attempt, joined } = await begin(owner, requestedBy, purchase);
  if (joined) return urlOf(attempt.id);
  const row = eq(checkoutAttempts.id, attempt.id);
  try {
    const session = await create(attempt.id);
    await db
      .update(checkoutAttempts)
      .set({
        checkoutId: session.checkoutId,
        expiresAt: session.expiresAt,
        // Something else may have happened to it meanwhile (superseded): then only the checkout id is worth keeping.
        checkoutUrl: sql`CASE WHEN ${checkoutAttempts.status} = 'starting' THEN ${session.url} END`,
        status: sql`CASE WHEN ${checkoutAttempts.status} = 'starting' THEN 'open' ELSE ${checkoutAttempts.status} END`,
        updatedAt: new Date(),
      })
      .where(row);
    return session.url;
  } catch (e) {
    await db
      .update(checkoutAttempts)
      .set({ status: "failed", lastError: (e instanceof Error ? e.message : String(e)).slice(0, 500), updatedAt: new Date() })
      .where(and(row, eq(checkoutAttempts.status, "starting")))
      .catch((err) => console.error("could not record a failed checkout", attempt.id, err));
    throw e;
  }
}

/** The customer came back from checkout without paying. */
export async function cancelAttempt(owner: BillingOwner, id: string): Promise<void> {
  await db
    .update(checkoutAttempts)
    .set({ status: "cancelled", checkoutUrl: null, updatedAt: new Date() })
    .where(and(eq(checkoutAttempts.id, id), ownedBy(owner), eq(checkoutAttempts.status, "open")));
}

/**
 * Has a recent attempt been paid without its webhook having arrived yet?
 * Starting another then would charge twice. Looks back an hour at most, so a
 * webhook that never comes can't stop anyone for longer.
 */
export async function paymentBeingConfirmed(owner: BillingOwner, kind: Purchase["kind"]): Promise<boolean> {
  const recent = await db
    .select({ checkoutId: checkoutAttempts.checkoutId })
    .from(checkoutAttempts)
    .where(
      and(
        ownedBy(owner),
        eq(checkoutAttempts.kind, kind),
        ne(checkoutAttempts.status, "completed"),
        isNotNull(checkoutAttempts.checkoutId),
        gt(checkoutAttempts.createdAt, new Date(Date.now() - 60 * 60_000))
      )
    )
    .orderBy(desc(checkoutAttempts.createdAt))
    .limit(3);
  return (await Promise.all(recent.map((a) => checkoutCompleted(a.checkoutId!)))).includes(true);
}

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

/**
 * The attempt a payment belongs to, locked until the transaction ends. Throws
 * AttemptMismatch if the payment names an attempt that isn't this owner's, or
 * one made for a different checkout. Null for a checkout made before attempts
 * were recorded, whose reference was the owner's id.
 */
export async function attemptOf(
  tx: Tx,
  paid: { attemptId: string | null; reference: string | null; checkoutId: string | null; ownerType: string; ownerId: string }
): Promise<CheckoutAttempt | null> {
  if (!paid.attemptId) {
    if (paid.reference && paid.reference !== paid.ownerId) throw new AttemptMismatch(`reference ${paid.reference} isn't this owner's`);
    return null;
  }
  if (paid.reference && paid.reference !== paid.attemptId) throw new AttemptMismatch(`reference ${paid.reference} isn't attempt ${paid.attemptId}`);
  const [a] = UUID.test(paid.attemptId) ? await tx.select().from(checkoutAttempts).where(eq(checkoutAttempts.id, paid.attemptId)).for("update") : [];
  if (!a) throw new AttemptMismatch(`no attempt ${paid.attemptId}`);
  if (a.ownerType !== paid.ownerType || a.ownerId !== paid.ownerId) throw new AttemptMismatch(`attempt ${a.id} belongs to another owner`);
  if (a.checkoutId && paid.checkoutId && a.checkoutId !== paid.checkoutId) throw new AttemptMismatch(`attempt ${a.id} was for checkout ${a.checkoutId}`);
  return a;
}
export class AttemptMismatch extends Error {}

export async function completeAttempt(tx: Tx, id: string, checkoutId: string, at: Date): Promise<void> {
  await tx.update(checkoutAttempts).set({ status: "completed", checkoutId, checkoutUrl: null, completedAt: at, updatedAt: new Date() }).where(eq(checkoutAttempts.id, id));
}

/** Bachs says the attempt expired, or a payment on it was declined. History only: a completed one stays completed, and neither blocks another attempt. */
export async function closeAttempt(reference: string | null, status: "expired" | "failed"): Promise<void> {
  if (!reference || !UUID.test(reference)) return;
  const from = status === "expired" ? ne(checkoutAttempts.status, "completed") : eq(checkoutAttempts.status, "open");
  await db.update(checkoutAttempts).set({ status, checkoutUrl: null, updatedAt: new Date() }).where(and(eq(checkoutAttempts.id, reference), from));
}
