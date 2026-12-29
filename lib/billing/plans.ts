/**
 * THE single source of plan limits and prices. Nothing else in the codebase
 * hardcodes an allowance or a price: server checks read limits through
 * lib/billing/entitlements.ts, checkout reads PRICES through
 * lib/billing/bachs.ts, and the pricing page and billing panel only display
 * them (lib/billing/catalog.ts). Safe to import from client components.
 *
 * Recording allowances, from costs checked 2026-12-27 (docs/launch.md has
 * the full working):
 *   Stream composite HD recording: $6.00 per 1,000 call minutes = $0.36/hour.
 *   Bachs international card fee: 5% + $0.40 (+1.5% for non-US cards).
 *   Pro    $7.99 nets ~$7.04 a month after fees ($79.99 yearly ~$6.20 a
 *          month); 10 h costs at most $3.60.
 *   Team   $5.99 seat nets ~$5.17 (one seat, monthly; ~$4.64 yearly); 5 h a
 *          seat costs at most $1.80.
 *   Free   2 h costs at most $0.72 a user, inside Stream's monthly credit.
 * Call minutes are billed separately by Stream and are the larger cost at
 * scale; recording is capped here because it is the one a single heavy user
 * can run up without limit.
 */

export type PlanId = "free" | "pro" | "team";
export type BillingInterval = "month" | "year";

export type PlanLimits = {
  /** People in one call, guests included. Enforced at admission and as a Stream call limit. */
  maxParticipants: number;
  /** Safety stop on every call, on every plan: not a monetisation lever. */
  maxMeetingDurationMinutes: number;
  /** Recording hours per calendar month (UTC), for the plan's owner. Team: per paid seat, pooled. */
  recordingHoursPerMonth: number;
  /** Days a recording is kept before it is deleted. */
  recordingRetentionDays: number;
  /** Team workspaces a person can own that are not on a Team subscription. */
  ownedWorkspaces: number;
  /** Members (owner included) in a workspace that is not on Team. Team: the paid seat count. */
  workspaceMembers: number;
  calendarIntegration: boolean;
  workspaceExport: boolean;
};

export const PLANS: Record<PlanId, { name: string; limits: PlanLimits }> = {
  free: {
    name: "Free",
    limits: {
      maxParticipants: 25,
      maxMeetingDurationMinutes: 6 * 60,
      recordingHoursPerMonth: 2,
      recordingRetentionDays: 30,
      ownedWorkspaces: 1,
      workspaceMembers: 5,
      calendarIntegration: false,
      workspaceExport: false,
    },
  },
  pro: {
    name: "Pro",
    limits: {
      maxParticipants: 100,
      maxMeetingDurationMinutes: 6 * 60,
      recordingHoursPerMonth: 10,
      recordingRetentionDays: 365,
      ownedWorkspaces: 1,
      workspaceMembers: 5,
      calendarIntegration: true,
      workspaceExport: true,
    },
  },
  team: {
    name: "Team",
    limits: {
      maxParticipants: 100,
      maxMeetingDurationMinutes: 6 * 60,
      recordingHoursPerMonth: 5, // per paid seat, pooled across the workspace
      recordingRetentionDays: 365,
      ownedWorkspaces: 1,
      workspaceMembers: 0, // = seats; see entitlements
      calendarIntegration: true,
      workspaceExport: true,
    },
  },
};

/** The trial: Pro for the person, Team-level for workspaces they own, within these bounds. */
export const TRIAL = {
  days: 7,
  /** Members a trial-owned workspace can have (stands in for paid seats). */
  workspaceMembers: 10,
  /** Recording hours in total during the trial, across personal and owned workspaces. */
  recordingHours: 5,
  /**
   * Accounts created before this instant never get a trial automatically
   * (admins can still grant one). Set TRIAL_ELIGIBLE_FROM to the launch date
   * (ISO 8601); unset means no automatic trials at all, which is the safe
   * default until launch.
   */
  eligibleFrom(): Date | null {
    const v = process.env.TRIAL_ELIGIBLE_FROM;
    if (!v) return null;
    const d = new Date(v);
    return Number.isNaN(d.getTime()) ? null : d;
  },
};

/**
 * Where recordings live. Stream keeps a recording for two weeks unless an
 * external bucket is configured in Stream (docs/launch.md). Until
 * RECORDING_STORAGE_EXTERNAL=true says that bucket exists, every plan's
 * retention is capped at Stream's own, so nothing is promised (on the
 * pricing page or in the product) that storage can't keep.
 */
export const RECORDING_STORAGE = {
  streamDefaultDays: 14,
  external(): boolean {
    return process.env.RECORDING_STORAGE_EXTERNAL === "true";
  },
};

/** Days recordings are actually kept on a plan, given the storage in place. */
export function effectiveRetentionDays(days: number): number {
  return RECORDING_STORAGE.external() ? days : Math.min(days, RECORDING_STORAGE.streamDefaultDays);
}

/** The trial is on offer to new accounts only once its start date has passed. */
export function trialOpen(now = new Date()): boolean {
  const from = TRIAL.eligibleFrom();
  return !!from && from.getTime() <= now.getTime();
}

/** How long a lapsed paid plan's extras linger before Free limits apply to stored data. */
export const GRACE = {
  /** A failed renewal keeps the plan for this long while the provider retries. */
  pastDueDays: 14,
  /** After a downgrade, recordings beyond Free retention are kept this much longer. */
  downgradeRecordingDays: 30,
  /** Warning before a recording is deleted by retention. */
  recordingExpiryWarningDays: 7,
};

/** Workspace and account deletion lifecycle. */
export const LIFECYCLE = {
  workspacePurgeDays: 30,
  readNotificationRetentionDays: 90,
  processedWebhookRetentionDays: 30,
  emailLogRetentionDays: 90,
};

export type PaidPlan = Exclude<PlanId, "free">;
export type Currency = "USD" | "NGN";

/**
 * Prices, per currency, as the amount charged for one period: `month` is
 * the monthly price, `year` the full 12-month price (never a per-month
 * rate; use monthlyEquivalent() for display). Team prices are per seat.
 *
 * USD is a real subscription: Bachs bills the card every month or year.
 * NGN is prepaid: Bachs does not bill naira on a schedule (its subscriptions
 * are USD card only), so a Nigerian customer pays once, by card or bank
 * transfer, for 1 or 12 months, and renews by paying again. Nothing renews
 * or charges automatically. Change a price here and every surface follows;
 * USD prices must also match the Bachs products (pnpm billing:setup-products).
 */
export const PRICES: Record<Currency, Record<PaidPlan, Record<BillingInterval, number>>> = {
  USD: { pro: { month: 7.99, year: 79.99 }, team: { month: 5.99, year: 59.99 } },
  NGN: { pro: { month: 9_999, year: 99_999 }, team: { month: 7_499, year: 74_999 } },
};

/** How each currency is collected: an auto-renewing subscription, or a prepaid period. */
export const COLLECTION: Record<Currency, "subscription" | "prepaid"> = { USD: "subscription", NGN: "prepaid" };

/** Months a purchase covers, by interval. */
export const MONTHS: Record<BillingInterval, number> = { month: 1, year: 12 };

/** Calendar months later (UTC), clamped to the last day of a shorter month: Jan 31 + 1 = Feb 28. */
export function addMonths(from: Date, months: number): Date {
  const d = new Date(from.getTime());
  const day = d.getUTCDate();
  d.setUTCDate(1);
  d.setUTCMonth(d.getUTCMonth() + months);
  const last = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
  d.setUTCDate(Math.min(day, last));
  return d;
}

/** Rounds to the currency's smallest displayed unit: cents for USD, whole naira for NGN. */
function roundMoney(amount: number, currency: Currency): number {
  return currency === "NGN" ? Math.round(amount) : Math.round(amount * 100) / 100;
}

/** What one checkout charges: the period's price x seats. */
export function chargeFor(currency: Currency, plan: PaidPlan, interval: BillingInterval, seats = 1): number {
  return roundMoney(PRICES[currency][plan][interval] * (plan === "team" ? Math.max(1, seats) : 1), currency);
}

/** A period's price spread over its months, for display only ("$6.67/month equivalent"). Never charged. */
export function monthlyEquivalent(amount: number, interval: BillingInterval, currency: Currency): number {
  return roundMoney(amount / MONTHS[interval], currency);
}

/** Percent saved by paying yearly, per currency and plan (rounded). */
export function yearlySaving(currency: Currency, plan: PaidPlan = "pro"): number {
  const p = PRICES[currency][plan];
  return Math.round((1 - p.year / (p.month * MONTHS.year)) * 100);
}

/** "$5", "$7.99", "₦99,999". Whole amounts drop the decimals; anything else shows two. */
export function formatMoney(amount: number, currency: Currency): string {
  const whole = amount % 1 === 0;
  return new Intl.NumberFormat(currency === "NGN" ? "en-NG" : "en-US", {
    style: "currency",
    currency,
    currencyDisplay: "narrowSymbol",
    minimumFractionDigits: whole ? 0 : 2,
    maximumFractionDigits: whole ? 0 : 2,
  }).format(amount);
}

export function priceLabel(plan: PaidPlan, interval: BillingInterval, currency: Currency = "USD"): string {
  const amount = formatMoney(PRICES[currency][plan][interval], currency);
  return plan === "team" ? `${amount} per seat / ${interval}` : `${amount} / ${interval}`;
}
