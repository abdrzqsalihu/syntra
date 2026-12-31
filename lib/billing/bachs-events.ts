import "server-only";
import { and, eq, isNull, lte, or, sql } from "drizzle-orm";

import { db } from "@/lib/db";
import type { Database } from "@/lib/db/client";
import { billingTransactions, subscriptions, users, workspaceMembers } from "@/lib/db/schema";
import { sendTransactionalEmail } from "@/lib/email/resend";
import { reportError } from "@/lib/monitoring";
import { createNotificationOnce } from "@/lib/notify";
import { siteUrl } from "@/lib/site";

import { planForProduct } from "./bachs";
import { addMonths, PLANS, type BillingInterval, type PaidPlan } from "./plans";

/**
 * Bachs webhook handler: mirrors subscription, invoice and prepaid-payment
 * state into Syntra's tables, which are all entitlements read. Runs inside
 * the webhook inbox (lib/webhook-inbox.ts), so an event id is processed once
 * and a failure is retried. Bachs delivers at least once and not in order:
 * a subscription event older than the stored state (event created_at) is
 * ignored, and a prepaid payment is applied once per checkout id.
 *
 *   customer.subscription.created/updated/deleted   USD subscriptions
 *   invoice.paid / invoice.payment_failed           USD billing history, dunning notice
 *   checkout.completed (metadata.kind prepaid*)     NGN prepaid periods and seat top-ups
 */

type Owner = { ownerType: "user" | "workspace"; ownerId: string };
type Data = Record<string, unknown>;

export const PREPAID_PROVIDER = "bachs_prepaid";
export const prepaidSubscriptionId = (o: Owner) => `prepaid_${o.ownerType}_${o.ownerId}`;

/** Payments and the hourly job that closes ended periods take turns on one prepaid id: call first, then read. Held until the transaction ends. */
export const lockPrepaid = (tx: Pick<Database, "execute">, subId: string) => tx.execute(sql`SELECT pg_advisory_xact_lock(hashtextextended(${`prepaid:${subId}`}, 0))`);

const str = (v: unknown) => (typeof v === "string" && v ? v : null);
const date = (v: unknown) => (typeof v === "string" && v ? new Date(v) : null);
const obj = (v: unknown): Data => (v && typeof v === "object" ? (v as Data) : {});
/** Bachs money is a decimal string; billing_transactions stores minor units. */
const minor = (v: unknown) => {
  const n = typeof v === "string" || typeof v === "number" ? Number(v) : NaN;
  return Number.isFinite(n) ? Math.round(n * 100) : null;
};

function ownerOf(metadata: unknown): Owner | null {
  const m = obj(metadata);
  if ((m.ownerType === "user" || m.ownerType === "workspace") && typeof m.ownerId === "string" && m.ownerId) return { ownerType: m.ownerType, ownerId: m.ownerId };
  return null;
}

/** The person to tell about billing: the user, or the workspace's owner. */
export async function billingContact(o: Owner): Promise<{ id: string; email: string; name: string } | null> {
  let userId = o.ownerId;
  if (o.ownerType === "workspace") {
    const [m] = await db
      .select({ userId: workspaceMembers.userId })
      .from(workspaceMembers)
      .where(and(eq(workspaceMembers.workspaceId, o.ownerId), eq(workspaceMembers.role, "owner")));
    if (!m) return null;
    userId = m.userId;
  }
  const [u] = await db.select({ id: users.id, email: users.email, name: users.name, deletedAt: users.deletedAt }).from(users).where(eq(users.id, userId));
  return u && !u.deletedAt ? u : null;
}

export function billingUrl(o: Owner) {
  return new URL(o.ownerType === "workspace" ? `/workspaces/${o.ownerId}/settings#billing` : "/settings#billing", siteUrl()).toString();
}

async function notifyPaymentFailed(o: Owner, planName: string, key: string) {
  const who = await billingContact(o);
  if (!who) return;
  const payload = { planName, ...(o.ownerType === "workspace" ? { workspaceId: o.ownerId } : {}) };
  await createNotificationOnce(who.id, "payment_failed", payload, `payment_failed:${key}`);
  await sendTransactionalEmail({
    dedupeKey: `payment_failed:${key}`,
    toEmail: who.email,
    type: "notice",
    payload: {
      subject: `Your ${planName} payment didn't go through`,
      heading: "We couldn't take your payment",
      paragraphs: [
        `The latest payment for ${planName} failed. Bachs, our payment provider, retries it automatically over the next nine days and emails you a link to pay.`,
        "Your plan keeps working while that happens. Updating your card now avoids any interruption.",
      ],
      ctaLabel: "Update payment method",
      ctaUrl: billingUrl(o),
    },
  });
}

type Status = "active" | "trialing" | "past_due" | "paused" | "canceled";
function mapStatus(raw: string | null): Status {
  switch (raw) {
    case "trialing":
    case "active":
    case "past_due":
    case "canceled":
      return raw;
    // Bachs' "unpaid" (recovery exhausted, account set to "mark unpaid") and "paused" both mean no access.
    case "unpaid":
    case "paused":
      return "paused";
    default:
      return "active";
  }
}

export async function upsertSubscription(d: Data, eventAt: Date) {
  const providerSubscriptionId = str(d.subscription_id) ?? str(d.id);
  if (!providerSubscriptionId) throw new Error("subscription event without subscription_id");
  const [existing] = await db.select().from(subscriptions).where(eq(subscriptions.providerSubscriptionId, providerSubscriptionId));
  if (existing?.providerUpdatedAt && existing.providerUpdatedAt.getTime() > eventAt.getTime()) return; // older than what's stored

  const owner = existing ? { ownerType: existing.ownerType, ownerId: existing.ownerId } : ownerOf(d.metadata);
  if (!owner) throw new Error(`subscription ${providerSubscriptionId} has no Syntra owner in metadata`);

  const mapped = planForProduct(str(d.product_id) ?? str(obj(d.product).id));
  const plan = mapped?.plan ?? existing?.plan;
  const interval: BillingInterval = mapped?.interval ?? existing?.interval ?? (obj(d.billing_cycle).interval === "year" ? "year" : "month");
  if (!plan) throw new Error(`subscription ${providerSubscriptionId} has an unrecognised product`);

  const status = mapStatus(str(d.status));
  const canceledAt = date(d.canceled_at);
  const quantity = typeof d.quantity === "number" ? d.quantity : null;
  const customerId = str(obj(d.customer).customer_id) ?? str(d.customer_id);

  const values = {
    ownerType: owner.ownerType,
    ownerId: owner.ownerId,
    plan,
    interval,
    status,
    seats: plan === "team" ? Math.max(1, quantity ?? existing?.seats ?? 1) : 1,
    provider: "bachs",
    providerSubscriptionId,
    providerCustomerId: customerId ?? existing?.providerCustomerId ?? null,
    currentPeriodStart: date(d.current_period_start) ?? existing?.currentPeriodStart ?? null,
    currentPeriodEnd: status === "canceled" ? (canceledAt ?? eventAt) : (date(d.current_period_end) ?? existing?.currentPeriodEnd ?? null),
    cancelAtPeriodEnd: d.cancel_at_period_end === true,
    pastDueSince: status === "past_due" ? (existing?.pastDueSince ?? eventAt) : null,
    endedAt: status === "canceled" ? (canceledAt ?? eventAt) : null,
    providerUpdatedAt: eventAt,
    updatedAt: new Date(),
  };
  await db.insert(subscriptions).values(values).onConflictDoUpdate({
    target: subscriptions.providerSubscriptionId,
    set: values,
    // Checked again as it writes: a newer event may have landed since the read above.
    setWhere: or(isNull(subscriptions.providerUpdatedAt), lte(subscriptions.providerUpdatedAt, eventAt)),
  });
}

async function upsertInvoice(d: Data, type: string) {
  const invoiceId = str(d.invoice_id) ?? str(d.id);
  if (!invoiceId) throw new Error("invoice event without invoice_id");
  const providerSubscriptionId = str(obj(d.subscription).subscription_id) ?? str(d.subscription_id);
  let owner = ownerOf(d.metadata);
  let planName = "your plan";
  if (providerSubscriptionId) {
    const [s] = await db.select().from(subscriptions).where(eq(subscriptions.providerSubscriptionId, providerSubscriptionId));
    if (s) {
      owner ??= { ownerType: s.ownerType, ownerId: s.ownerId };
      planName = PLANS[s.plan].name;
    }
  }
  if (!owner) return; // not one of ours (or the subscription event hasn't arrived; the retry job runs it again)

  const paid = type === "invoice.paid";
  const values = {
    ownerType: owner.ownerType,
    ownerId: owner.ownerId,
    providerTransactionId: invoiceId,
    providerSubscriptionId,
    status: paid ? "paid" : "failed",
    total: minor(paid ? (d.amount_paid ?? d.total) : (d.amount_remaining ?? d.total)),
    currency: str(d.currency)?.toUpperCase() ?? null,
    invoiceNumber: null,
    billedAt: date(d.created_at),
    updatedAt: new Date(),
  };
  // A later "paid" overrides an earlier "failed" for the same invoice, never the other way round.
  const [prior] = await db.select({ status: billingTransactions.status }).from(billingTransactions).where(eq(billingTransactions.providerTransactionId, invoiceId));
  if (prior?.status === "paid" && !paid) return;
  await db.insert(billingTransactions).values(values).onConflictDoUpdate({ target: billingTransactions.providerTransactionId, set: values });

  if (!paid) await notifyPaymentFailed(owner, planName, `inv:${invoiceId}`);
}

/**
 * NGN prepaid: a paid one-time checkout extends (or starts) the owner's
 * prepaid period, or adds seats to it. Applied exactly once per checkout id
 * (the billing_transactions insert is the guard, in the same transaction),
 * and only if the amount and currency are the ones Syntra priced.
 *
 * The new end date is worked out from the stored one, so payments for one
 * owner take turns: each waits for the one before it to commit, then reads
 * what that left. The lock is on the owner's prepaid id, not the row, because
 * a first payment has no row to lock.
 */
async function applyPrepaid(d: Data) {
  const m = obj(d.metadata);
  const owner = ownerOf(m);
  const checkoutId = str(d.checkout_id) ?? str(d.id);
  if (!owner || !checkoutId) throw new Error("prepaid checkout without owner or checkout_id");
  if (d.payment_status !== "paid") return;

  const kind = m.kind as "prepaid" | "prepaid_seats";
  const plan = (m.plan === "team" ? "team" : "pro") as PaidPlan;
  const interval: BillingInterval = m.interval === "year" ? "year" : "month";
  const months = Math.max(1, Number(m.months) || (interval === "year" ? 12 : 1));
  const seats = Math.max(1, Number(m.seats) || 1);
  const currency = str(d.currency)?.toUpperCase();
  const paidMinor = minor(d.amount);
  const expectedMinor = minor(m.expectedAmount);
  const customerId = str(obj(d.charge).customer_id) ?? str(obj(d.customer).id) ?? str(obj(d.customer).customer_id);
  const amountOk = currency === "NGN" && paidMinor !== null && expectedMinor !== null && paidMinor >= expectedMinor;

  await db.transaction(async (tx) => {
    const inserted = await tx
      .insert(billingTransactions)
      .values({
        ownerType: owner.ownerType,
        ownerId: owner.ownerId,
        providerTransactionId: checkoutId,
        providerSubscriptionId: prepaidSubscriptionId(owner),
        status: amountOk ? "paid" : "review",
        total: paidMinor,
        currency: currency ?? null,
        billedAt: date(d.completed_at) ?? new Date(),
      })
      .onConflictDoNothing()
      .returning({ id: billingTransactions.id });
    if (inserted.length === 0) return; // this checkout was already applied
    if (!amountOk) {
      await reportError(new Error(`prepaid checkout ${checkoutId}: paid ${paidMinor} ${currency}, expected ${expectedMinor} NGN; not applied`), { source: "server", extra: { checkoutId } });
      return;
    }

    const subId = prepaidSubscriptionId(owner);
    await lockPrepaid(tx, subId);
    const now = new Date(); // after any wait
    const [existing] = await tx.select().from(subscriptions).where(eq(subscriptions.providerSubscriptionId, subId));
    const running = !!existing?.currentPeriodEnd && existing.currentPeriodEnd.getTime() > now.getTime() && existing.status !== "canceled";

    if (kind === "prepaid_seats") {
      if (!running || !existing) throw new Error(`seat top-up ${checkoutId} for ${subId} with no running period`);
      await tx.update(subscriptions).set({ seats: existing.seats + seats, updatedAt: now }).where(eq(subscriptions.id, existing.id));
      return;
    }

    const start = running ? existing!.currentPeriodEnd! : now;
    const values = {
      ownerType: owner.ownerType,
      ownerId: owner.ownerId,
      plan,
      interval,
      status: "active" as const,
      seats: plan === "team" ? (running ? Math.max(existing!.seats, seats) : seats) : 1,
      provider: PREPAID_PROVIDER,
      providerSubscriptionId: subId,
      providerCustomerId: customerId ?? existing?.providerCustomerId ?? null,
      currentPeriodStart: running ? existing!.currentPeriodStart : now,
      currentPeriodEnd: addMonths(start, months),
      cancelAtPeriodEnd: true, // never renews by itself
      pastDueSince: null,
      endedAt: null,
      providerUpdatedAt: now,
      updatedAt: now,
    };
    await tx.insert(subscriptions).values(values).onConflictDoUpdate({ target: subscriptions.providerSubscriptionId, set: values });
  });
}

export async function handleBachsEvent(event: Record<string, unknown>): Promise<void> {
  const type = typeof event.type === "string" ? event.type : "";
  const data = obj(event.data);
  const at = date(event.created_at) ?? new Date();
  if (type.startsWith("customer.subscription.")) return upsertSubscription(data, at);
  if (type === "invoice.paid" || type === "invoice.payment_failed") return upsertInvoice(data, type);
  if (type === "checkout.completed") {
    const kind = obj(data.metadata).kind;
    if (kind === "prepaid" || kind === "prepaid_seats") return applyPrepaid(data);
  }
  // Other events (collection.*, customer.*, payout.*, ...) carry nothing Syntra stores.
}
