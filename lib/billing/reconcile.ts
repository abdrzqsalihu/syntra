import "server-only";
import { and, asc, eq, gt, inArray, isNull, lte, or, lt } from "drizzle-orm";

import { db } from "@/lib/db";
import { subscriptions } from "@/lib/db/schema";
import { sendTransactionalEmail } from "@/lib/email/resend";

import { bachsConfigured, fetchSubscription } from "./bachs";
import { billingContact, billingUrl, lockPrepaid, PREPAID_PROVIDER, upsertSubscription } from "./bachs-events";
import { PLANS } from "./plans";

/**
 * Hourly billing upkeep, all idempotent:
 *  - prepaid (NGN) periods: a reminder three days before the end, then the
 *    period is closed when it ends (status canceled, so the downgrade grace
 *    in entitlements applies). Entitlements already stop at the end date on
 *    their own; this only tidies the row and tells the person.
 *  - USD subscriptions: any row whose period has run out without a renewal
 *    event, or that hasn't heard from Bachs in two days, is re-read from
 *    Bachs and mirrored, so a lost webhook can't leave a plan wrong for long.
 */

const DAY = 24 * 60 * 60 * 1000;
const REMIND_DAYS = 3;

const dateText = (d: Date) => d.toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });

export async function remindPrepaidEnding(limit = 50): Promise<{ reminded: number }> {
  const now = new Date();
  const rows = await db
    .select()
    .from(subscriptions)
    .where(
      and(
        eq(subscriptions.provider, PREPAID_PROVIDER),
        eq(subscriptions.status, "active"),
        gt(subscriptions.currentPeriodEnd, now),
        lte(subscriptions.currentPeriodEnd, new Date(now.getTime() + REMIND_DAYS * DAY))
      )
    )
    .limit(limit);
  let reminded = 0;
  for (const s of rows) {
    const who = await billingContact(s);
    if (!who || !s.currentPeriodEnd) continue;
    const planName = PLANS[s.plan].name;
    await sendTransactionalEmail({
      dedupeKey: `prepaid_ending:${s.providerSubscriptionId}:${s.currentPeriodEnd.toISOString().slice(0, 10)}`,
      toEmail: who.email,
      type: "notice",
      payload: {
        subject: `${planName} ends on ${dateText(s.currentPeriodEnd)}`,
        heading: `Your ${planName} period is ending`,
        paragraphs: [
          `${planName}${s.ownerType === "workspace" ? ` for this workspace (${s.seats} ${s.seats === 1 ? "seat" : "seats"})` : ""} is paid up to ${dateText(s.currentPeriodEnd)}. Naira payments don't renew automatically, so nothing will be charged.`,
          "To keep it, pay for another month or year before then; the new period starts when the current one ends. If you don't, the plan moves to Free and nothing is deleted.",
        ],
        ctaLabel: `Renew ${planName}`,
        ctaUrl: billingUrl(s),
      },
    });
    reminded++;
  }
  return { reminded };
}

/**
 * The first read only finds candidates: a renewal may be landing on any of
 * them. Each is closed on its own, after waiting for any payment in progress
 * (lockPrepaid), and only if the row still says it has ended.
 */
export async function closeEndedPrepaid(limit = 100): Promise<{ closed: number }> {
  const ended = (now: Date) => and(eq(subscriptions.provider, PREPAID_PROVIDER), eq(subscriptions.status, "active"), lte(subscriptions.currentPeriodEnd, now));
  const candidates = await db.select({ id: subscriptions.id, subId: subscriptions.providerSubscriptionId }).from(subscriptions).where(ended(new Date())).limit(limit);
  let closed = 0;
  for (const c of candidates) {
    const [s] = await db.transaction(async (tx) => {
      await lockPrepaid(tx, c.subId);
      const now = new Date();
      return tx
        .update(subscriptions)
        .set({ status: "canceled", endedAt: subscriptions.currentPeriodEnd, updatedAt: now })
        .where(and(eq(subscriptions.id, c.id), ended(now)))
        .returning();
    });
    if (!s?.currentPeriodEnd) continue; // renewed, or closed by another run
    closed++;
    const who = await billingContact(s);
    if (!who) continue;
    const planName = PLANS[s.plan].name;
    await sendTransactionalEmail({
      dedupeKey: `prepaid_ended:${s.providerSubscriptionId}:${s.currentPeriodEnd.toISOString().slice(0, 10)}`,
      toEmail: who.email,
      type: "notice",
      payload: {
        subject: `${planName} has ended`,
        heading: `${planName} has ended`,
        paragraphs: [
          `The paid period ended, so ${s.ownerType === "workspace" ? "the workspace is" : "your account is"} on Free now. Nothing was deleted, and recordings beyond Free's limit are kept for another 30 days.`,
          `You can pay for ${planName} again at any time.`,
        ],
        ctaLabel: `Renew ${planName}`,
        ctaUrl: billingUrl(s),
      },
    });
  }
  return { closed };
}

export async function reconcileSubscriptions(limit = 20): Promise<{ checked: number; updated: number }> {
  if (!bachsConfigured()) return { checked: 0, updated: 0 };
  const now = new Date();
  const rows = await db
    .select()
    .from(subscriptions)
    .where(
      and(
        eq(subscriptions.provider, "bachs"),
        inArray(subscriptions.status, ["active", "trialing", "past_due"]),
        or(lt(subscriptions.currentPeriodEnd, new Date(now.getTime() - 60 * 60 * 1000)), lt(subscriptions.providerUpdatedAt, new Date(now.getTime() - 2 * DAY)))
      )
    )
    .orderBy(asc(subscriptions.providerUpdatedAt))
    .limit(limit);
  let updated = 0;
  for (const s of rows) {
    const remote = await fetchSubscription(s.providerSubscriptionId);
    if (!remote) {
      // Gone at Bachs: treat as ended now, unless an event for it arrived while we were asking.
      const ended = await db
        .update(subscriptions)
        .set({ status: "canceled", endedAt: now, currentPeriodEnd: now, providerUpdatedAt: now, updatedAt: now })
        .where(and(eq(subscriptions.id, s.id), s.providerUpdatedAt ? eq(subscriptions.providerUpdatedAt, s.providerUpdatedAt) : isNull(subscriptions.providerUpdatedAt)))
        .returning({ id: subscriptions.id });
      updated += ended.length;
      continue;
    }
    await upsertSubscription({ ...remote, subscription_id: remote.id }, now);
    updated++;
  }
  return { checked: rows.length, updated };
}
