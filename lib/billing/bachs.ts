import "server-only";
import { Bachs, BachsApiError, webhooks, type WebhookEvent } from "@bachs/sdk";

import { chargeFor, MONTHS, type BillingInterval, type Currency, type PaidPlan } from "./plans";

/**
 * Bachs adapter: the only file that knows Bachs' API. Everything else talks
 * in Syntra terms (plan, interval, seats, owner, currency) and reads state
 * from the subscriptions table, which lib/billing/bachs-events.ts keeps in
 * step from Bachs' webhooks.
 *
 * Two ways of collecting, because of what Bachs supports:
 *   USD  a recurring card subscription on one of four Bachs products
 *        (Pro/Team x monthly/yearly). Bachs renews, retries failed renewals
 *        and emails the customer a recovery link.
 *   NGN  a one-time checkout (NGN card or bank transfer) for 1 or 12 months,
 *        priced here from plans.ts. It never renews by itself; Syntra
 *        reminds the customer before it ends (lib/billing/reconcile.ts).
 *
 * Configuration (docs/launch.md, "Bachs"):
 *   BACHS_API_KEY            sk_sandbox_... or sk_live_... (the prefix picks the environment)
 *   BACHS_WEBHOOK_SECRET     the endpoint's whsec_... signing secret
 *   BACHS_PRODUCT_PRO_MONTH / BACHS_PRODUCT_PRO_YEAR /
 *   BACHS_PRODUCT_TEAM_MONTH / BACHS_PRODUCT_TEAM_YEAR   USD product ids (prod_...)
 *     created by `pnpm billing:setup-products`
 */

export class BillingProviderError extends Error {
  constructor(
    message: string,
    public readonly status: number
  ) {
    super(message);
    this.name = "BillingProviderError";
  }
}

function apiKey(): string | undefined {
  return process.env.BACHS_API_KEY?.trim() || undefined;
}

export function bachsEnvironment(): "sandbox" | "production" {
  return apiKey()?.startsWith("sk_live_") ? "production" : "sandbox";
}

function apiBase(): string {
  return bachsEnvironment() === "production" ? "https://api.bachs.io" : "https://sandbox-api.bachs.io";
}

let client: Bachs | null = null;
function bachs(): Bachs {
  const key = apiKey();
  if (!key) throw new BillingProviderError("Billing is not configured", 503);
  if (!client) client = new Bachs({ apiKey: key, timeoutMs: 15_000 });
  return client;
}

export function productId(plan: PaidPlan, interval: BillingInterval): string | undefined {
  return process.env[`BACHS_PRODUCT_${plan.toUpperCase()}_${interval.toUpperCase()}`]?.trim() || undefined;
}

/** Reverse lookup for webhooks: which Syntra plan and interval a Bachs product is. */
export function planForProduct(id: string | null | undefined): { plan: PaidPlan; interval: BillingInterval } | null {
  if (!id) return null;
  for (const plan of ["pro", "team"] as const) {
    for (const interval of ["month", "year"] as const) {
      if (productId(plan, interval) === id) return { plan, interval };
    }
  }
  return null;
}

/** Can checkout open in this currency? USD needs the four products; NGN only the keys. */
export function checkoutConfigured(currency: Currency): boolean {
  const keys = !!(apiKey() && process.env.BACHS_WEBHOOK_SECRET);
  if (!keys) return false;
  if (currency === "NGN") return true;
  return !!(productId("pro", "month") && productId("pro", "year") && productId("team", "month") && productId("team", "year"));
}

/** Keys present at all (admin health, the webhook route). */
export function bachsConfigured(): boolean {
  return !!(apiKey() && process.env.BACHS_WEBHOOK_SECRET);
}

function wrap(e: unknown, fallback: string): never {
  if (e instanceof BachsApiError) {
    console.error("bachs api error", e.statusCode, e.errorCode, e.requestId, e.message);
    throw new BillingProviderError(e.statusCode >= 500 ? fallback : (e.message || fallback), e.statusCode);
  }
  if (e instanceof BillingProviderError) throw e;
  console.error("bachs request failed", e);
  throw new BillingProviderError(fallback, 502);
}

/** Raw HTTP for the endpoints the SDK doesn't wrap (subscription changes). */
async function call<T>(method: "PATCH" | "POST" | "GET", path: string, body?: unknown, idempotencyKey?: string): Promise<T> {
  const key = apiKey();
  if (!key) throw new BillingProviderError("Billing is not configured", 503);
  const res = await fetch(`${apiBase()}${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${key}`,
      "Content-Type": "application/json",
      ...(idempotencyKey ? { "Idempotency-Key": idempotencyKey } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(15_000),
    cache: "no-store",
  });
  const json = (await res.json().catch(() => ({}))) as Record<string, unknown> & { message?: string; error?: { message?: string } | string };
  if (!res.ok) {
    const msg = typeof json.error === "string" ? json.error : (json.error?.message ?? json.message);
    console.error("bachs api error", method, path, res.status, msg);
    throw new BillingProviderError(res.status >= 500 ? "The payment provider didn't respond. Try again in a moment." : (msg ?? `Request failed (${res.status})`), res.status);
  }
  return json as T;
}

/** What Syntra writes on every checkout, so the webhook knows whose payment it is. All strings (Bachs metadata). */
export type CheckoutMetadata = {
  kind: "subscription" | "prepaid" | "prepaid_seats";
  ownerType: "user" | "workspace";
  ownerId: string;
  plan: PaidPlan;
  interval: BillingInterval;
  seats: string;
  currency: Currency;
  requestedBy: string;
  /** The checkout_attempts row, also sent as the payment reference. */
  attempt: string;
  /** Prepaid only: the amount Syntra priced, checked against what was paid. */
  expectedAmount?: string;
  /** Prepaid only: months covered. */
  months?: string;
};

type CheckoutInput = {
  customer: { customerId: string } | { email: string; name: string };
  successUrl: string;
  cancelUrl: string;
  metadata: CheckoutMetadata;
};

const toCustomer = (c: CheckoutInput["customer"]) => ("customerId" in c ? { customer_id: c.customerId } : { email: c.email, name: c.name });

/** USD: hosted checkout for a recurring product. Seats are the quantity. */
export async function createSubscriptionCheckout(input: CheckoutInput & { plan: PaidPlan; interval: BillingInterval; seats: number }) {
  const product = productId(input.plan, input.interval);
  if (!product) throw new BillingProviderError("This plan isn't available yet", 503);
  try {
    const session = await bachs().checkoutSessions.create(
      {
        product_cart: [{ product_id: product, quantity: input.plan === "team" ? Math.max(1, input.seats) : 1 }],
        customer: toCustomer(input.customer),
        billing_currency: "USD",
        payment_method_types: ["USD_CARD"],
        success_url: input.successUrl,
        cancel_url: input.cancelUrl,
        // Bachs accepts a reference once, for good, even if its checkout is never paid: always the attempt, never the owner.
        reference: input.metadata.attempt,
        metadata: input.metadata,
        expires_in_minutes: 60,
      },
      { idempotencyKey: input.metadata.attempt }
    );
    return { checkoutId: session.checkout_id, url: session.checkout_url, expiresAt: session.expires_at ? new Date(session.expires_at) : null };
  } catch (e) {
    wrap(e, "Checkout couldn't be started. Try again in a moment.");
  }
}

/** NGN: hosted one-time checkout (card or bank transfer) for an amount priced here. */
export async function createPrepaidCheckout(input: CheckoutInput & { amount: number }) {
  try {
    const session = await bachs().checkoutSessions.create(
      {
        pricing: { currency: "NGN", amount: input.amount.toFixed(2), price_type: "fixed" },
        customer: toCustomer(input.customer),
        billing_currency: "NGN",
        payment_method_types: ["NGN_CARD", "NGN_BANK_TRANSFER"],
        success_url: input.successUrl,
        cancel_url: input.cancelUrl,
        // Bachs accepts a reference once, for good, even if its checkout is never paid: always the attempt, never the owner.
        reference: input.metadata.attempt,
        metadata: input.metadata,
        expires_in_minutes: 60,
      },
      { idempotencyKey: input.metadata.attempt }
    );
    return { checkoutId: session.checkout_id, url: session.checkout_url, expiresAt: session.expires_at ? new Date(session.expires_at) : null };
  } catch (e) {
    wrap(e, "Checkout couldn't be started. Try again in a moment.");
  }
}

/** Whether a checkout has been paid, or null if Bachs doesn't say in time. */
export async function checkoutCompleted(checkoutId: string): Promise<boolean | null> {
  try {
    return (await bachs().checkoutSessions.get(checkoutId, { timeoutMs: 5000, maxRetries: 0 })).status === "completed";
  } catch (e) {
    console.error("bachs checkout lookup failed", checkoutId, e instanceof Error ? e.message : e);
    return null;
  }
}

/** Bachs' hosted customer portal: card, invoices, cancellation. The URL is a credential; one per click. */
export async function portalUrl(customerId: string): Promise<string> {
  try {
    return (await bachs().customerPortal.createSession(customerId)).url;
  } catch (e) {
    wrap(e, "The billing portal couldn't be opened.");
  }
}

/** Cancel at the end of the paid period. Access continues until then. */
export async function cancelAtPeriodEnd(subscriptionId: string) {
  try {
    await bachs().subscriptions.cancel(subscriptionId, { cancel_at_period_end: true, reason: "Cancelled from Syntra settings" });
  } catch (e) {
    wrap(e, "The subscription couldn't be cancelled.");
  }
}

/** Ends a subscription now (account or workspace deletion). No automatic refund. */
export async function cancelImmediately(subscriptionId: string) {
  try {
    await bachs().subscriptions.cancel(subscriptionId, { cancel_at_period_end: false, reason: "Account or workspace deleted" });
  } catch (e) {
    if (e instanceof BachsApiError && (e.statusCode === 400 || e.statusCode === 404)) return; // already cancelled or gone
    wrap(e, "The subscription couldn't be cancelled.");
  }
}

/** Team seat count (the new total), prorated now. */
export async function setSeats(subscriptionId: string, seats: number, idempotencyKey: string) {
  await call("PATCH", `/v1/subscriptions/${encodeURIComponent(subscriptionId)}`, { seats: Math.max(1, seats), proration_behavior: "invoice_now" }, idempotencyKey);
}

/**
 * Monthly <-> yearly. Bachs stages a change of billing cycle and applies it at
 * the next renewal (pending_update), so nothing is charged now.
 */
export async function switchProduct(subscriptionId: string, plan: PaidPlan, interval: BillingInterval, idempotencyKey: string) {
  const product = productId(plan, interval);
  if (!product) throw new BillingProviderError("This plan isn't available yet", 503);
  await call("PATCH", `/v1/subscriptions/${encodeURIComponent(subscriptionId)}`, { product_id: product, proration_behavior: "invoice_now" }, idempotencyKey);
}

/** The current state of one subscription, for reconciliation. */
export async function fetchSubscription(subscriptionId: string) {
  try {
    return await bachs().subscriptions.get(subscriptionId);
  } catch (e) {
    if (e instanceof BachsApiError && e.statusCode === 404) return null;
    wrap(e, "The subscription couldn't be read.");
  }
}

/** Verifies X-Bachs-Signature-V2 over the raw body (HMAC-SHA256, 5-minute tolerance). Throws on a bad signature. */
export function verifyWebhook(rawBody: string, headers: Headers, secret: string): WebhookEvent {
  return webhooks.constructEvent(rawBody, headers, secret, { toleranceSeconds: 300 });
}

/** NGN prepaid price for a purchase, with the months it covers. */
export function prepaidQuote(plan: PaidPlan, interval: BillingInterval, seats: number) {
  return { amount: chargeFor("NGN", plan, interval, seats), months: MONTHS[interval] };
}
