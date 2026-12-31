"use server";

import { currentUser } from "@clerk/nextjs/server";
import { and, count, desc, eq, gte, isNull } from "drizzle-orm";
import { z } from "zod";

import { cancelAttempt, openCheckout, paymentBeingConfirmed } from "@/lib/billing/attempts";
import {
  cancelAtPeriodEnd,
  checkoutConfigured,
  createPrepaidCheckout,
  createSubscriptionCheckout,
  portalUrl,
  prepaidQuote,
  setSeats,
  switchProduct,
  BillingProviderError,
  type CheckoutMetadata,
} from "@/lib/billing/bachs";
import { PREPAID_PROVIDER } from "@/lib/billing/bachs-events";
import { requestCurrency } from "@/lib/billing/currency";
import { poolOf, recordingPool, recordingSecondsUsed, retentionDaysFor, subscriptionIsLive, userPlan, workspacePlan, type BillingOwner } from "@/lib/billing/entitlements";
import { COLLECTION, effectiveRetentionDays, monthlyEquivalent, PLANS, PRICES, trialOpen, type BillingInterval, type Currency, type PaidPlan } from "@/lib/billing/plans";
import { primaryEmailOf, upsertUserFromClerk } from "@/lib/clerk-sync";
import { db } from "@/lib/db";
import { billingTransactions, invitations, subscriptions, workspaceMembers, workspaces, type Subscription } from "@/lib/db/schema";
import { displayNameOf } from "@/lib/display-name";
import { siteUrl } from "@/lib/site";
import { requireWorkspaceRole } from "@/lib/workspace-access";

/**
 * Billing for a person (Pro) or a workspace (Team, owner only). Prices,
 * seats, currency and the owner are always decided here; the browser is only
 * sent to the Bachs checkout URL this file created. Plan state comes from
 * Bachs' webhooks (lib/billing/bachs-events.ts), never from the redirect
 * back from checkout.
 *
 * Currency: an owner with a running plan keeps that plan's currency (a USD
 * subscription, or an NGN prepaid period); otherwise it is this request's
 * country (lib/billing/currency.ts).
 */

type Result<T> = { ok: true; data: T } | { ok: false; message: string };
const fail = (message: string): { ok: false; message: string } => ({ ok: false, message });
const providerMessage = (e: unknown, fallback: string) => (e instanceof BillingProviderError && e.status < 500 ? e.message : fallback);

const DAY = 24 * 60 * 60 * 1000;
/** Bachs' smallest NGN card or bank-transfer payment. */
const NGN_MINIMUM = 100;

async function requireUser() {
  const u = await currentUser();
  if (!u) throw new Error("You need to be signed in");
  await upsertUserFromClerk(db, u);
  return u;
}

const ownerInput = z.discriminatedUnion("type", [z.object({ type: z.literal("user") }), z.object({ type: z.literal("workspace"), id: z.string().min(1) })]);
type OwnerInput = z.infer<typeof ownerInput>;

/** Resolves and authorises the billing owner: yourself, or a workspace you own (admins may read, not change). */
async function resolveOwner(input: OwnerInput, userId: string, readOnly = false): Promise<BillingOwner> {
  const o = ownerInput.parse(input);
  if (o.type === "user") return { type: "user", id: userId };
  await requireWorkspaceRole(db, o.id, userId, readOnly ? "workspace.update" : "workspace.billing");
  return { type: "workspace", id: o.id };
}

async function ownerSubscriptions(owner: BillingOwner) {
  return db
    .select()
    .from(subscriptions)
    .where(and(eq(subscriptions.ownerType, owner.type), eq(subscriptions.ownerId, owner.id)))
    .orderBy(subscriptions.cancelAtPeriodEnd, desc(subscriptions.updatedAt)); // as entitlements choose it
}

async function seatsInUse(workspaceId: string): Promise<number> {
  const [{ members }] = await db.select({ members: count() }).from(workspaceMembers).where(eq(workspaceMembers.workspaceId, workspaceId));
  const [{ pending }] = await db
    .select({ pending: count() })
    .from(invitations)
    .where(and(eq(invitations.workspaceId, workspaceId), eq(invitations.status, "pending"), gte(invitations.expiresAt, new Date())));
  return members + pending;
}

const isPrepaid = (s: Pick<Subscription, "provider"> | null | undefined) => s?.provider === PREPAID_PROVIDER;
const currencyOf = (s: Pick<Subscription, "provider">): Currency => (isPrepaid(s) ? "NGN" : "USD");

async function billingCurrency(live: Subscription | null): Promise<Currency> {
  return live ? currencyOf(live) : requestCurrency();
}

function returnUrls(owner: BillingOwner, attempt: string) {
  const path = owner.type === "workspace" ? `/workspaces/${owner.id}/settings` : "/settings";
  // Bachs refuses localhost return URLs, even in sandbox. For a local sandbox test, BACHS_RETURN_BASE_URL
  // can name any public origin (the browser lands there after paying); production leaves it unset.
  const base = process.env.BACHS_RETURN_BASE_URL?.trim() ? new URL(process.env.BACHS_RETURN_BASE_URL.trim()) : siteUrl();
  return {
    successUrl: new URL(`${path}?checkout=success#billing`, base).toString(),
    cancelUrl: new URL(`${path}?checkout=cancelled&attempt=${attempt}#billing`, base).toString(),
  };
}

/**
 * For changes to a running subscription: a double click or a retry is one
 * change. Bachs answers a repeated key from memory without doing anything, so
 * the key names the state being changed too: 3 seats to 5, back to 3, then to
 * 5 again are three changes.
 */
const changeKey = (sub: Subscription, ...change: (string | number)[]) =>
  `syntra:${sub.providerSubscriptionId}:${sub.providerUpdatedAt?.getTime() ?? 0}:${change.join(":")}:${Math.floor(Date.now() / 1_800_000)}`.slice(0, 255);

const CONFIRMING = "Your last payment went through and is being confirmed. Your plan updates here in a moment.";
const CHECKOUT_FAILED = "Checkout couldn't be started. Try again in a moment.";

export type BillingOverview = {
  owner: BillingOwner;
  /** Checkout can open in this owner's billing currency. */
  configured: boolean;
  currency: Currency;
  collection: "subscription" | "prepaid";
  plan: "free" | "pro" | "team" | "trial";
  planName: string;
  trialEndsAt: Date | null;
  subscription:
    | (Pick<Subscription, "plan" | "interval" | "status" | "seats" | "currentPeriodEnd" | "cancelAtPeriodEnd" | "pastDueSince"> & { prepaid: boolean })
    | null;
  /** A Bachs customer exists, so the hosted portal can open. */
  portal: boolean;
  usage: { recordingSeconds: number; recordingAllowanceSeconds: number; members: number | null; memberLimit: number | null };
  /** Monthly rates in this owner's currency. */
  prices: Record<PaidPlan, Record<BillingInterval, number>>;
  history: { id: string; status: string; total: number | null; currency: string | null; billedAt: Date | null }[];
  /** What the current plan allows, as enforced. */
  limits: { maxParticipants: number; retentionDays: number; calendar: boolean; export: boolean };
  /** For a person: workspaces they own, each billed on its own (Team). */
  ownedWorkspaces: { id: string; name: string; plan: string }[];
  /** Recording retention each plan actually gives in this deployment (storage-capped). */
  planRetention: { free: number; pro: number; team: number };
  trialOpen: boolean;
  /** NGN Team: the price of one added seat for the rest of the current period. */
  seatTopUp: { perSeat: number; daysLeft: number } | null;
};

async function planLimitsFor(owner: BillingOwner): Promise<BillingOverview["limits"]> {
  let limits;
  if (owner.type === "workspace") limits = (await workspacePlan(owner.id)).limits;
  else {
    const up = await userPlan(owner.id);
    limits = PLANS[up.plan === "trial" ? "pro" : up.plan].limits;
  }
  return { maxParticipants: limits.maxParticipants, retentionDays: await retentionDaysFor(owner), calendar: limits.calendarIntegration, export: limits.workspaceExport };
}

async function ownedWorkspacesOf(userId: string) {
  const rows = await db
    .select({ id: workspaces.id, name: workspaces.name })
    .from(workspaceMembers)
    .innerJoin(workspaces, eq(workspaces.id, workspaceMembers.workspaceId))
    .where(and(eq(workspaceMembers.userId, userId), eq(workspaceMembers.role, "owner"), isNull(workspaces.deletedAt)));
  return Promise.all(rows.map(async (w) => ({ ...w, plan: (await workspacePlan(w.id)).plan as string })));
}

/** NGN seat top-up price: the period's per-seat monthly equivalent for the days left, rounded up to NGN 100. */
function seatTopUpFor(sub: Subscription): { perSeat: number; daysLeft: number } | null {
  if (!isPrepaid(sub) || sub.plan !== "team" || !sub.currentPeriodEnd) return null;
  const daysLeft = Math.ceil((sub.currentPeriodEnd.getTime() - Date.now()) / DAY);
  if (daysLeft <= 0) return null;
  const perSeat = Math.max(NGN_MINIMUM, Math.ceil((monthlyEquivalent(PRICES.NGN.team[sub.interval], sub.interval, "NGN") * daysLeft) / 30 / 100) * 100);
  return { perSeat, daysLeft };
}

export async function getBillingOverview(input: OwnerInput): Promise<Result<BillingOverview>> {
  try {
    const user = await requireUser();
    const owner = await resolveOwner(input, user.id, true);
    const subs = await ownerSubscriptions(owner);
    const live = subs.find((s) => subscriptionIsLive(s)) ?? null;
    const currency = await billingCurrency(live);

    let plan: BillingOverview["plan"];
    let trialEndsAt: Date | null = null;
    let members: number | null = null;
    let memberLimit: number | null = null;
    if (owner.type === "user") {
      const up = await userPlan(owner.id);
      plan = up.plan;
      trialEndsAt = up.trialEndsAt;
    } else {
      const wp = await workspacePlan(owner.id);
      plan = wp.plan;
      if (wp.plan === "trial") trialEndsAt = (await userPlan(wp.ownerId)).trialEndsAt;
      members = await seatsInUse(owner.id);
      memberLimit = wp.limits.workspaceMembers;
    }

    // A workspace that isn't on Team shares its owner's allowance, so that is the balance shown for it.
    const pool = owner.type === "user" ? await poolOf(owner) : await recordingPool({ workspaceId: owner.id, createdBy: user.id });

    const history = await db
      .select({
        id: billingTransactions.providerTransactionId,
        status: billingTransactions.status,
        total: billingTransactions.total,
        currency: billingTransactions.currency,
        billedAt: billingTransactions.billedAt,
      })
      .from(billingTransactions)
      .where(and(eq(billingTransactions.ownerType, owner.type), eq(billingTransactions.ownerId, owner.id)))
      .orderBy(desc(billingTransactions.createdAt))
      .limit(24);

    return {
      ok: true,
      data: {
        owner,
        configured: checkoutConfigured(currency),
        currency,
        collection: COLLECTION[currency],
        plan,
        planName: plan === "trial" ? "Trial" : PLANS[plan].name,
        trialEndsAt,
        subscription: live
          ? {
              plan: live.plan,
              interval: live.interval,
              status: live.status,
              seats: live.seats,
              currentPeriodEnd: live.currentPeriodEnd,
              cancelAtPeriodEnd: live.cancelAtPeriodEnd,
              pastDueSince: live.pastDueSince,
              prepaid: isPrepaid(live),
            }
          : null,
        portal: subs.some((s) => !!s.providerCustomerId),
        usage: { recordingSeconds: await recordingSecondsUsed(pool), recordingAllowanceSeconds: pool.allowanceSeconds, members, memberLimit },
        prices: PRICES[currency],
        history,
        limits: await planLimitsFor(owner),
        ownedWorkspaces: owner.type === "user" ? await ownedWorkspacesOf(owner.id) : [],
        planRetention: {
          free: effectiveRetentionDays(PLANS.free.limits.recordingRetentionDays),
          pro: effectiveRetentionDays(PLANS.pro.limits.recordingRetentionDays),
          team: effectiveRetentionDays(PLANS.team.limits.recordingRetentionDays),
        },
        trialOpen: trialOpen(),
        seatTopUp: live ? seatTopUpFor(live) : null,
      },
    };
  } catch (e) {
    console.error("billing overview failed", e);
    return fail("Billing details aren't available right now.");
  }
}

const checkoutInput = z.object({
  owner: ownerInput,
  interval: z.enum(["month", "year"]),
  seats: z.number().int().min(1).max(500).optional(),
});

/**
 * Starts a Bachs hosted checkout and returns its URL.
 *  USD: a new subscription (refused if one is already running; manage that instead).
 *  NGN: a prepaid month or year. With a period already running it renews
 *       (the new period starts when the current one ends), at the current
 *       seat count; add seats separately.
 */
export async function startCheckout(input: unknown): Promise<Result<{ url: string }>> {
  try {
    const user = await requireUser();
    const parsed = checkoutInput.safeParse(input);
    if (!parsed.success) return fail("Something about that request wasn't right.");
    const owner = await resolveOwner(parsed.data.owner, user.id);
    const plan: PaidPlan = owner.type === "user" ? "pro" : "team";
    const interval = parsed.data.interval as BillingInterval;

    const subs = await ownerSubscriptions(owner);
    const live = subs.find((s) => subscriptionIsLive(s)) ?? null;
    const currency = await billingCurrency(live);
    if (!checkoutConfigured(currency)) return fail("Paid plans aren't available yet.");
    if (live && !isPrepaid(live)) return fail("There's already a subscription here. Manage it instead of starting a new one.");
    if (live && isPrepaid(live) && live.plan !== plan) return fail("This plan is already paid for. Renew it instead.");

    let seats = 1;
    if (plan === "team") {
      const inUse = await seatsInUse(owner.id);
      seats = live ? Math.max(live.seats, inUse) : Math.max(parsed.data.seats ?? inUse, inUse);
    }
    const email = primaryEmailOf(user);
    if (!email) return fail("Your account needs an email address first.");
    const customerId = subs.find((s) => s.providerCustomerId)?.providerCustomerId;
    const customer = customerId ? { customerId } : { email, name: displayNameOf(user) || email };
    const kind = COLLECTION[currency];
    if (await paymentBeingConfirmed(owner, kind)) return fail(CONFIRMING);

    const base = { kind, ownerType: owner.type, ownerId: owner.id, plan, interval, seats: String(seats), currency, requestedBy: user.id };
    if (kind === "subscription") {
      const url = await openCheckout(owner, user.id, { kind, plan, interval, seats, currency, amount: null }, (attempt) => {
        const metadata: CheckoutMetadata = { ...base, attempt };
        return createSubscriptionCheckout({ plan, interval, seats, customer, ...returnUrls(owner, attempt), metadata });
      });
      return { ok: true, data: { url } };
    }

    const quote = prepaidQuote(plan, interval, seats);
    const url = await openCheckout(owner, user.id, { kind, plan, interval, seats, currency, amount: Math.round(quote.amount * 100) }, (attempt) => {
      const metadata: CheckoutMetadata = { ...base, attempt, expectedAmount: quote.amount.toFixed(2), months: String(quote.months) };
      return createPrepaidCheckout({ amount: quote.amount, customer, ...returnUrls(owner, attempt), metadata });
    });
    return { ok: true, data: { url } };
  } catch (e) {
    console.error("checkout failed", e);
    return fail(CHECKOUT_FAILED);
  }
}

/** Back from checkout without paying. Only keeps the record straight: a new checkout can start whether or not this is ever called. */
export async function cancelCheckout(input: unknown): Promise<void> {
  try {
    const user = await requireUser();
    const { owner, attempt } = z.object({ owner: ownerInput, attempt: z.uuid() }).parse(input);
    await cancelAttempt(await resolveOwner(owner, user.id), attempt);
  } catch (e) {
    console.error("recording a cancelled checkout failed", e);
  }
}

async function liveSub(owner: BillingOwner) {
  return (await ownerSubscriptions(owner)).find((s) => subscriptionIsLive(s)) ?? null;
}

/** Bachs' hosted customer portal: card, invoices and receipts, cancellation. */
export async function openBillingPortal(input: unknown): Promise<Result<{ url: string }>> {
  try {
    const user = await requireUser();
    const owner = await resolveOwner(ownerInput.parse(input), user.id);
    const subs = await ownerSubscriptions(owner);
    const customerId = subs.find((s) => s.providerCustomerId)?.providerCustomerId;
    if (!customerId) return fail("There's no billing account here yet.");
    return { ok: true, data: { url: await portalUrl(customerId) } };
  } catch (e) {
    console.error("portal failed", e);
    return fail(providerMessage(e, "The billing portal couldn't be opened."));
  }
}

/** USD: cancels at the end of the paid period (nothing is refunded or cut off early). NGN periods don't renew, so there's nothing to cancel. */
export async function cancelPlan(input: unknown): Promise<Result<{ endsAt: Date | null }>> {
  try {
    const user = await requireUser();
    const owner = await resolveOwner(ownerInput.parse(input), user.id);
    const sub = await liveSub(owner);
    if (!sub) return fail("There's no active subscription to cancel.");
    if (isPrepaid(sub)) return fail("Naira plans don't renew by themselves, so there's nothing to cancel. It ends on its date.");
    if (sub.cancelAtPeriodEnd) return { ok: true, data: { endsAt: sub.currentPeriodEnd } };
    await cancelAtPeriodEnd(sub.providerSubscriptionId);
    await db.update(subscriptions).set({ cancelAtPeriodEnd: true, updatedAt: new Date() }).where(eq(subscriptions.id, sub.id));
    return { ok: true, data: { endsAt: sub.currentPeriodEnd } };
  } catch (e) {
    console.error("cancel failed", e);
    return fail(providerMessage(e, "The subscription couldn't be cancelled. Try again, or use the billing portal."));
  }
}

const changeInput = z.object({ workspaceId: z.string().min(1), seats: z.number().int().min(1).max(500) });

/** USD Team: change the seat count (never below seats in use), prorated by Bachs now. */
export async function changeTeamPlan(input: unknown): Promise<Result<null>> {
  try {
    const user = await requireUser();
    const parsed = changeInput.safeParse(input);
    if (!parsed.success) return fail("Something about that request wasn't right.");
    const owner = await resolveOwner({ type: "workspace", id: parsed.data.workspaceId }, user.id);
    const sub = await liveSub(owner);
    if (!sub || sub.plan !== "team") return fail("This workspace isn't on Team.");
    if (isPrepaid(sub)) return fail("Add seats to a naira plan with “Add seats”; to pay for fewer, renew with fewer when it ends.");
    const inUse = await seatsInUse(owner.id);
    if (parsed.data.seats < inUse) return fail(`${inUse} seats are in use (members and pending invitations). Remove someone first.`);
    if (parsed.data.seats === sub.seats) return { ok: true, data: null };
    await setSeats(sub.providerSubscriptionId, parsed.data.seats, changeKey(sub, "seats", parsed.data.seats));
    return { ok: true, data: null };
  } catch (e) {
    console.error("plan change failed", e);
    return fail(providerMessage(e, "The change couldn't be made. Try again in a moment."));
  }
}

const topUpInput = z.object({ workspaceId: z.string().min(1), add: z.number().int().min(1).max(500) });

/** NGN Team: pay for extra seats for the rest of the current period. Returns a checkout URL. */
export async function addPrepaidSeats(input: unknown): Promise<Result<{ url: string }>> {
  try {
    const user = await requireUser();
    const parsed = topUpInput.safeParse(input);
    if (!parsed.success) return fail("Something about that request wasn't right.");
    const owner = await resolveOwner({ type: "workspace", id: parsed.data.workspaceId }, user.id);
    const sub = await liveSub(owner);
    const quote = sub ? seatTopUpFor(sub) : null;
    if (!sub || !quote) return fail("Seats can be added to a running naira Team plan only.");
    if (!checkoutConfigured("NGN")) return fail("Payments aren't available right now.");
    const email = primaryEmailOf(user);
    if (!email) return fail("Your account needs an email address first.");
    if (await paymentBeingConfirmed(owner, "prepaid_seats")) return fail(CONFIRMING);
    const amount = quote.perSeat * parsed.data.add;
    const purchase = { kind: "prepaid_seats", plan: "team", interval: sub.interval, seats: parsed.data.add, currency: "NGN", amount: Math.round(amount * 100) } as const;
    const url = await openCheckout(owner, user.id, purchase, (attempt) => {
      const metadata: CheckoutMetadata = {
        kind: "prepaid_seats",
        ownerType: "workspace",
        ownerId: owner.id,
        plan: "team",
        interval: sub.interval,
        seats: String(parsed.data.add),
        currency: "NGN",
        requestedBy: user.id,
        attempt,
        expectedAmount: amount.toFixed(2),
      };
      return createPrepaidCheckout({
        amount,
        customer: sub.providerCustomerId ? { customerId: sub.providerCustomerId } : { email, name: displayNameOf(user) || email },
        ...returnUrls(owner, attempt),
        metadata,
      });
    });
    return { ok: true, data: { url } };
  } catch (e) {
    console.error("seat top-up failed", e);
    return fail(CHECKOUT_FAILED);
  }
}

/** USD Pro or Team: switch between monthly and yearly. Bachs applies it at the next renewal. */
export async function changeBillingInterval(input: { owner: OwnerInput; interval: BillingInterval }): Promise<Result<null>> {
  try {
    const user = await requireUser();
    const interval = z.enum(["month", "year"]).parse(input.interval);
    const owner = await resolveOwner(input.owner, user.id);
    const sub = await liveSub(owner);
    if (!sub || sub.status === "canceled" || sub.cancelAtPeriodEnd) return fail("There's no active subscription to change.");
    if (isPrepaid(sub)) return fail("Choose monthly or yearly when you renew a naira plan.");
    if (sub.interval === interval) return { ok: true, data: null };
    await switchProduct(sub.providerSubscriptionId, sub.plan, interval, changeKey(sub, "interval", interval));
    return { ok: true, data: null };
  } catch (e) {
    console.error("interval change failed", e);
    return fail(providerMessage(e, "The billing period couldn't be changed. Try again in a moment."));
  }
}

/** What the signed-in person's own plan allows, for showing or hiding features in the UI. The server re-checks on use. */
export async function getMyEntitlements(): Promise<{ plan: string; export: boolean; calendar: boolean }> {
  const u = await currentUser();
  if (!u) return { plan: "free", export: false, calendar: false };
  const up = await userPlan(u.id);
  const limits = PLANS[up.plan === "trial" ? "pro" : up.plan].limits;
  return { plan: up.plan, export: limits.workspaceExport, calendar: limits.calendarIntegration };
}

/** A workspace's plan allowances, for members who can see its settings. */
export async function getWorkspaceEntitlements(workspaceId: string): Promise<{ plan: string; export: boolean }> {
  const user = await requireUser();
  await requireWorkspaceRole(db, workspaceId, user.id, "workspace.update");
  const wp = await workspacePlan(workspaceId);
  return { plan: wp.plan, export: wp.limits.workspaceExport };
}

/** A one-line account notice for the app shell: a failed payment, a prepaid plan about to end, or trial days left. Null when there's nothing to say. */
export type AccountNoticeData = { kind: "trial" | "past_due" | "ending"; text: string; href: string; action: string };

const daysUntil = (d: Date) => Math.max(0, Math.ceil((d.getTime() - Date.now()) / DAY));
const inDays = (n: number) => (n <= 1 ? "today" : n === 2 ? "tomorrow" : `in ${n} days`);

export async function getAccountNotice(): Promise<AccountNoticeData | null> {
  try {
    const u = await currentUser();
    if (!u) return null;
    const up = await userPlan(u.id);
    if (up.subscription?.status === "past_due")
      return { kind: "past_due", text: "Your last payment didn't go through. Update your card to keep Pro.", href: "/settings#billing", action: "Update payment" };
    // A Team workspace this person owns and pays for.
    const [ws] = await db
      .select({ id: workspaces.id, name: workspaces.name })
      .from(subscriptions)
      .innerJoin(workspaces, eq(workspaces.id, subscriptions.ownerId))
      .where(and(eq(subscriptions.ownerType, "workspace"), eq(subscriptions.status, "past_due"), eq(workspaces.createdBy, u.id), isNull(workspaces.deletedAt)))
      .limit(1);
    if (ws)
      return { kind: "past_due", text: `The last payment for ${ws.name} didn't go through. Update the card to keep Team.`, href: `/workspaces/${ws.id}/settings#billing`, action: "Update payment" };
    // A prepaid (naira) Pro period ending within three days.
    const s = up.subscription;
    if (s && isPrepaid(s) && s.currentPeriodEnd && s.currentPeriodEnd.getTime() - Date.now() < 3 * DAY)
      return { kind: "ending", text: `Your Pro plan ends ${inDays(daysUntil(s.currentPeriodEnd))}. Naira plans don't renew by themselves.`, href: "/settings#billing", action: "Renew" };
    if (up.plan === "trial" && up.trialEndsAt) {
      const days = daysUntil(up.trialEndsAt);
      return { kind: "trial", text: days <= 1 ? "Your trial ends today." : `${days} days left in your trial.`, href: "/settings#billing", action: "See plans" };
    }
    return null;
  } catch {
    return null;
  }
}
