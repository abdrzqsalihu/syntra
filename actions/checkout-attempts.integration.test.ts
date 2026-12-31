import { createHmac, randomUUID } from "node:crypto";
import { NextRequest } from "next/server";
import { asc, eq, inArray, like, or } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { db } from "@/lib/db/client";
import { billingTransactions, checkoutAttempts, emailLog, notifications, processedWebhookEvents, subscriptions, users, workspaceMembers, workspaces } from "@/lib/db/schema";

// The production connection pool, so requests made at once really overlap.
vi.hoisted(() =>
  Object.assign(process.env, {
    NODE_ENV: "production",
    BACHS_API_KEY: "sk_sandbox_test",
    BACHS_WEBHOOK_SECRET: "whsec_test",
    BACHS_PRODUCT_PRO_MONTH: "prod_test_pro_m",
    BACHS_PRODUCT_PRO_YEAR: "prod_test_pro_y",
    BACHS_PRODUCT_TEAM_MONTH: "prod_test_team_m",
    BACHS_PRODUCT_TEAM_YEAR: "prod_test_team_y",
  })
);

/**
 * Checkout from the button to the webhook: the real server actions, Bachs'
 * real SDK, signed webhooks through the real route, and a real database.
 * Only Bachs' server is a stand-in. It keeps the rules the sandbox was seen
 * to keep: a reference is accepted once for good, a repeated idempotency key
 * replays its answer, and one reused for a different request is refused.
 */

const run = `attempts-${Date.now()}`;
type Person = { id: string; firstName: string; imageUrl: string; primaryEmailAddressId: string; emailAddresses: { id: string; emailAddress: string }[] };
const signedIn = vi.hoisted(() => ({ user: null as unknown, currency: "NGN" as "NGN" | "USD" }));
vi.mock("@clerk/nextjs/server", () => ({
  currentUser: async () => signedIn.user,
  clerkClient: async () => ({ users: { getUser: async () => signedIn.user } }),
}));
vi.mock("@/lib/billing/currency", () => ({ requestCurrency: async () => signedIn.currency }));

type Session = { checkout_id: string; checkout_url: string; status: string; reference: string; metadata: Record<string, string>; amount: string; currency: string; cancel_url: string; created_at: string; expires_at: string };
const bachs = {
  sessions: new Map<string, Session>(),
  references: new Set<string>(),
  answers: new Map<string, { request: string; status: number; body: unknown }>(),
  changes: [] as Record<string, unknown>[],
  notRenewing: [] as string[],
  failNext: null as null | "refuse" | "lose the answer",
};

async function bachsServer(path: string, method: string, headers: Headers, raw: string): Promise<{ status: number; body: unknown }> {
  await new Promise((r) => setTimeout(r, 150));
  const key = headers.get("idempotency-key");
  const request = `${method} ${path} ${raw}`;
  const seen = key ? bachs.answers.get(key) : undefined;
  if (seen) return seen.request === request ? seen : { status: 409, body: { detail: "Idempotency-Key was already used with a different request", error_code: "IDEMPOTENCY_CONFLICT" } };
  const answer = (status: number, body: unknown) => {
    if (key && status < 300) bachs.answers.set(key, { request, status, body });
    return { status, body };
  };
  const id = path.split("/")[3];
  if (path === "/v1/checkout-sessions") {
    const b = JSON.parse(raw);
    if (bachs.failNext === "refuse") return (bachs.failNext = null), { status: 503, body: { detail: "Unavailable" } };
    if (bachs.references.has(b.reference)) return { status: 400, body: { detail: "Reference already exists for this organization", error_code: "BAD_REQUEST" } };
    bachs.references.add(b.reference);
    const checkout_id = `chk_${randomUUID()}`;
    const s: Session = {
      checkout_id,
      checkout_url: `https://checkout.test/${checkout_id}`,
      status: "open",
      reference: b.reference,
      metadata: b.metadata,
      amount: b.pricing?.amount ?? "5.99",
      currency: b.billing_currency,
      cancel_url: b.cancel_url,
      created_at: new Date().toISOString(),
      expires_at: new Date(Date.now() + 3_600_000).toISOString(),
    };
    bachs.sessions.set(checkout_id, s);
    if (bachs.failNext === "lose the answer") return (bachs.failNext = null), { status: 504, body: {} };
    return answer(201, s);
  }
  if (path.startsWith("/v1/checkout-sessions/")) return { status: 200, body: bachs.sessions.get(id) };
  if (path.startsWith("/v1/subscriptions/")) {
    if (method === "DELETE") bachs.notRenewing.push(id);
    else bachs.changes.push(JSON.parse(raw));
    return answer(200, { id, subscription_id: id, status: "active", created_at: new Date().toISOString(), updated_at: new Date().toISOString() });
  }
  throw new Error(`unexpected ${method} ${path}`);
}
const blocked = globalThis.fetch;
globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
  const req = new Request(input, init);
  const url = new URL(req.url);
  if (url.hostname !== "sandbox-api.bachs.io") return blocked(input, init);
  const { status, body } = await bachsServer(url.pathname, req.method, req.headers, await req.text());
  return Response.json(body, { status });
}) as typeof fetch;

const { startCheckout, addPrepaidSeats, cancelCheckout, changeTeamPlan } = await import("./billing.actions");
const { POST } = await import("@/app/api/webhooks/bachs/route");
const { userPlan, workspacePlan } = await import("@/lib/billing/entitlements");
const { addMonths } = await import("@/lib/billing/plans");

/** Delivers an event as Bachs does, signed. */
async function deliver(type: string, data: Record<string, unknown>, at = new Date()) {
  const body = JSON.stringify({ id: `evt_${run}_${randomUUID()}`, type, created_at: at.toISOString(), organization_id: "acct_test", data });
  const send = () => {
    const t = Math.floor(Date.now() / 1000);
    const v1 = createHmac("sha256", "whsec_test").update(`${t}.${body}`).digest("hex");
    return POST(new NextRequest("https://syntra.test/api/webhooks/bachs", { method: "POST", body, headers: { "X-Bachs-Signature-V2": `t=${t},v1=${v1}` } }));
  };
  return { status: (await send()).status, again: async () => (await send()).status };
}
const sessionAt = (url: string) => [...bachs.sessions.values()].find((s) => s.checkout_url === url)!;
const paidEvent = (s: Session, over: Record<string, unknown> = {}) => ({ ...s, status: "completed", payment_status: "paid", completed_at: new Date().toISOString(), customer: { customer_id: `cust_${run}` }, ...over });
const pay = async (s: Session) => {
  s.status = "completed";
  return deliver("checkout.completed", paidEvent(s));
};
const subscriptionEvent = (s: Session, subId: string, over: Record<string, unknown> = {}) => ({
  subscription_id: subId,
  customer: { customer_id: `cust_${run}` },
  product_id: s.metadata.plan === "team" ? "prod_test_team_m" : "prod_test_pro_m",
  status: "active",
  quantity: Number(s.metadata.seats),
  current_period_start: new Date().toISOString(),
  current_period_end: new Date(Date.now() + 30 * 86_400_000).toISOString(),
  cancel_at_period_end: false,
  canceled_at: null,
  metadata: s.metadata,
  ...over,
});

const people: string[] = [];
const spaces: string[] = [];
async function person(): Promise<Person> {
  const id = `${run}-u${people.length}`;
  people.push(id);
  await db.insert(users).values({ id, name: "Payer", email: `${id}@example.test` });
  return { id, firstName: "Payer", imageUrl: "", primaryEmailAddressId: "e1", emailAddresses: [{ id: "e1", emailAddress: `${id}@example.test` }] };
}
async function workspaceOf(p: Person): Promise<string> {
  const id = `${run}-w${spaces.length}`;
  spaces.push(id);
  await db.insert(workspaces).values({ id, name: "Attempts test", createdBy: p.id });
  await db.insert(workspaceMembers).values({ workspaceId: id, userId: p.id, role: "owner" });
  return id;
}
const attempts = (ownerId: string) => db.select().from(checkoutAttempts).where(eq(checkoutAttempts.ownerId, ownerId)).orderBy(asc(checkoutAttempts.createdAt));
const statuses = async (ownerId: string) => (await attempts(ownerId)).map((a) => a.status);
const payments = (ownerId: string) => db.select().from(billingTransactions).where(eq(billingTransactions.ownerId, ownerId));
const subs = (ownerId: string) => db.select().from(subscriptions).where(eq(subscriptions.ownerId, ownerId)).orderBy(asc(subscriptions.createdAt));
/** As if everything this owner did so far had happened that much earlier. */
async function letPass(ownerId: string, minutes: number) {
  const back = (d: Date | null) => d && new Date(d.getTime() - minutes * 60_000);
  for (const a of await attempts(ownerId)) await db.update(checkoutAttempts).set({ createdAt: back(a.createdAt)!, expiresAt: back(a.expiresAt) }).where(eq(checkoutAttempts.id, a.id));
}
const me = { type: "user" } as const;
/** Presses the button and expects to be sent to a checkout. */
async function start(input: unknown = { owner: me, interval: "month" }): Promise<Session> {
  const r = await startCheckout(input);
  if (!r.ok) throw new Error(`refused: ${r.message}`);
  return sessionAt(r.data.url);
}

let payer: Person;
beforeAll(() => {
  vi.spyOn(console, "error").mockImplementation(() => {});
});
beforeEach(async () => {
  payer = await person();
  signedIn.user = payer;
  signedIn.currency = "NGN";
  bachs.failNext = null;
});
afterAll(async () => {
  const owners = [...people, ...spaces];
  await db.delete(processedWebhookEvents).where(like(processedWebhookEvents.id, `evt_${run}%`));
  for (const t of [checkoutAttempts, billingTransactions, subscriptions]) await db.delete(t).where(inArray(t.ownerId, owners));
  await db.delete(emailLog).where(or(like(emailLog.toEmail, `${run}%`), like(emailLog.dedupeKey, `%${run}%`)));
  await db.delete(notifications).where(inArray(notifications.userId, people));
  await db.delete(workspaceMembers).where(inArray(workspaceMembers.workspaceId, spaces));
  await db.delete(workspaces).where(inArray(workspaces.id, spaces));
  await db.delete(users).where(inArray(users.id, people));
}, 60_000);

describe("starting again after not paying", { timeout: 60_000 }, () => {
  it.each(["NGN", "USD"] as const)("%s: cancelled, then started again at once: a new reference, and the new one can be paid", async (currency) => {
    signedIn.currency = currency;
    const first = await start();
    expect(first.reference).toBe((await attempts(payer.id))[0].id);
    const back = new URL(first.cancel_url).searchParams;
    expect(back.get("checkout")).toBe("cancelled");
    await cancelCheckout({ owner: me, attempt: back.get("attempt") });
    const second = await start();
    expect(second.reference).not.toBe(first.reference);
    expect(await statuses(payer.id)).toEqual(["cancelled", "open"]);
    if (currency === "USD") await deliver("customer.subscription.created", subscriptionEvent(second, `sub_${payer.id}`));
    expect((await pay(second)).status).toBe(200);
    expect((await userPlan(payer.id)).plan).toBe("pro");
    expect(await statuses(payer.id)).toEqual(["cancelled", "completed"]);
  });

  it("abandoned (window closed, connection lost), then retried days later, more than once", async () => {
    const refs = new Set<string>();
    for (let i = 0; i < 3; i++) {
      refs.add((await start()).reference);
      await letPass(payer.id, 2 * 24 * 60);
    }
    expect(refs.size).toBe(3);
    expect(await statuses(payer.id)).toEqual(["superseded", "superseded", "open"]);
  });

  it("expired, then retried", async () => {
    const first = await start();
    first.status = "expired";
    await letPass(payer.id, 61);
    expect((await deliver("checkout.expired", { ...first, payment_status: null })).status).toBe(200);
    expect(await statuses(payer.id)).toEqual(["expired"]);
    await pay(await start());
    expect((await userPlan(payer.id)).plan).toBe("pro");
  });

  it("card declined, then retried; paying the declined checkout after all still counts", async () => {
    const first = await start();
    await deliver("collection.failed", { charge_id: "ch_x", checkout_id: first.checkout_id, reference: first.reference, status: "FAILED" });
    expect(await statuses(payer.id)).toEqual(["failed"]);
    expect((await userPlan(payer.id)).plan).toBe("free");
    const second = await start();
    expect(second.reference).not.toBe(first.reference);
    await pay(first);
    expect((await userPlan(payer.id)).plan).toBe("pro");
    expect(await statuses(payer.id)).toEqual(["completed", "open"]);
  });

  it.each(["refuse", "lose the answer"] as const)("Bachs fails midway (%s): a plain message, and the next try works", async (how) => {
    bachs.failNext = how;
    expect(await startCheckout({ owner: me, interval: "month" })).toEqual({ ok: false, message: "Checkout couldn't be started. Try again in a moment." });
    expect(await statuses(payer.id)).toEqual(["failed"]);
    await start();
    expect(await statuses(payer.id)).toEqual(["failed", "open"]);
  });

  it("a request that died before saving Bachs' answer doesn't hold up the next", async () => {
    await start();
    await db.update(checkoutAttempts).set({ status: "starting", checkoutId: null, checkoutUrl: null }).where(eq(checkoutAttempts.ownerId, payer.id));
    await letPass(payer.id, 1);
    await start();
    expect(await statuses(payer.id)).toEqual(["superseded", "open"]);
  });

  it("Team, its renewal, and added seats can each be abandoned and started again", { timeout: 180_000 }, async () => {
    const ws = await workspaceOf(payer);
    const team = { owner: { type: "workspace", id: ws }, interval: "month", seats: 2 };
    const seats = async () => {
      const r = await addPrepaidSeats({ workspaceId: ws, add: 1 });
      if (!r.ok) throw new Error(r.message);
      return sessionAt(r.data.url);
    };
    await start(team);
    await letPass(ws, 60);
    await pay(await start(team));
    expect((await workspacePlan(ws)).seats).toBe(2);
    await letPass(ws, 60);
    await start(team); // a renewal
    await letPass(ws, 60);
    await pay(await start(team));
    const [s] = await subs(ws);
    expect(s.currentPeriodEnd).toEqual(addMonths(addMonths(s.currentPeriodStart!, 1), 1));
    await seats();
    await letPass(ws, 60);
    await pay(await seats());
    expect((await workspacePlan(ws)).seats).toBe(3);
  });
});

describe("what is paid counts once, for the right owner", { timeout: 60_000 }, () => {
  it("a repeated webhook, and a second event for the same payment, credit nothing more", async () => {
    const s = await start();
    const event = await pay(s);
    const [before] = await subs(payer.id);
    expect(await event.again()).toBe(200);
    await Promise.all([pay(s), pay(s)]);
    expect(await subs(payer.id)).toEqual([before]);
    expect(await payments(payer.id)).toHaveLength(1);
  });

  it("news of an older attempt after a newer one was paid changes nothing", async () => {
    const old = await start();
    await letPass(payer.id, 30);
    await pay(await start({ owner: me, interval: "year" }));
    const [before] = await subs(payer.id);
    await deliver("collection.failed", { checkout_id: old.checkout_id, reference: old.reference, status: "FAILED" });
    await deliver("checkout.expired", { ...old, payment_status: null });
    expect(await subs(payer.id)).toEqual([before]);
    expect(await payments(payer.id)).toHaveLength(1);
    expect(await statuses(payer.id)).toEqual(["expired", "completed"]);
  });

  it("an older attempt really paid later adds the month it bought, once, and leaves the newer choice in place", async () => {
    const old = await start();
    await letPass(payer.id, 30);
    await pay(await start({ owner: me, interval: "year" }));
    const [before] = await subs(payer.id);
    const late = await pay(old);
    await late.again();
    const [after] = await subs(payer.id);
    expect(after).toMatchObject({ status: "active", interval: "year", currentPeriodStart: before.currentPeriodStart });
    expect(after.currentPeriodEnd).toEqual(addMonths(before.currentPeriodEnd!, 1));
    // An expiry that turns up after the payment doesn't undo the record of it.
    await deliver("checkout.expired", { ...old, payment_status: null });
    expect(await statuses(payer.id)).toEqual(["completed", "completed"]);
  });

  it("paid, but the webhook isn't here yet: another checkout is held back, for an hour at most", async () => {
    (await start()).status = "completed";
    expect(await startCheckout({ owner: me, interval: "month" })).toMatchObject({ ok: false, message: expect.stringContaining("being confirmed") });
    await letPass(payer.id, 61);
    await start();
  });

  it("another owner's reference is refused, however it is presented", async () => {
    const theirs = await start();
    const other = await person();
    const asOther = { ...theirs.metadata, ownerId: other.id };
    const tries = [
      { ...theirs, metadata: asOther }, // their attempt, my account
      { ...theirs, metadata: { ...asOther, attempt: undefined } }, // the reference alone
      { ...theirs, reference: randomUUID(), metadata: asOther }, // reference and attempt disagree
      { ...theirs, reference: null, metadata: { ...asOther, attempt: randomUUID() } }, // no such attempt
    ];
    for (const t of tries) await deliver("checkout.completed", paidEvent({ ...t, checkout_id: `chk_${randomUUID()}` } as Session));
    expect((await payments(other.id)).map((p) => p.status)).toEqual(["review", "review", "review", "review"]);
    expect(await subs(other.id)).toEqual([]);
    expect(await statuses(payer.id)).toEqual(["open"]);
    // A subscription is refused outright, and cancelling someone else's attempt does nothing.
    signedIn.currency = "USD";
    expect((await deliver("customer.subscription.created", subscriptionEvent({ ...theirs, metadata: asOther }, `sub_${other.id}`))).status).toBe(500);
    expect(await subs(other.id)).toEqual([]);
    signedIn.user = other;
    await cancelCheckout({ owner: me, attempt: theirs.reference });
    expect(await statuses(payer.id)).toEqual(["open"]);
    // The rightful payment still goes through.
    await pay(theirs);
    expect((await userPlan(payer.id)).plan).toBe("pro");
  });

  it("a second checkout claiming an attempt already paid is held for review", async () => {
    const s = await start();
    await pay(s);
    const [before] = await subs(payer.id);
    await deliver("checkout.completed", paidEvent({ ...s, checkout_id: `chk_${randomUUID()}` }));
    expect(await subs(payer.id)).toEqual([before]);
    expect((await payments(payer.id)).map((p) => p.status).sort()).toEqual(["paid", "review"]);
  });

  it("a checkout opened by the previous version, with the owner's id as reference, is still honoured", async () => {
    const metadata = { kind: "prepaid", ownerType: "user", ownerId: payer.id, plan: "pro", interval: "month", seats: "1", currency: "NGN", requestedBy: payer.id, expectedAmount: "9999.00", months: "1" };
    await deliver("checkout.completed", { checkout_id: `chk_${randomUUID()}`, reference: payer.id, payment_status: "paid", amount: "9999.00", currency: "NGN", metadata });
    expect((await userPlan(payer.id)).plan).toBe("pro");
    await start();
  });
});

describe("several at once", { timeout: 60_000 }, () => {
  it("the same purchase requested five times together opens one checkout", async () => {
    const urls = await Promise.all([1, 2, 3, 4, 5].map(async () => (await start()).checkout_url));
    expect(new Set(urls).size).toBe(1);
    expect(await statuses(payer.id)).toEqual(["open"]);
  });

  it("monthly and yearly together: both open under their own references; paying both gives both, once each", async () => {
    const [m, y] = await Promise.all([start(), start({ owner: me, interval: "year" })]);
    expect(m.reference).not.toBe(y.reference);
    expect((await statuses(payer.id)).sort()).toEqual(["open", "superseded"]);
    await Promise.all([pay(m), pay(y), pay(m), pay(y)]);
    const [s, ...more] = await subs(payer.id);
    expect(more).toEqual([]);
    expect(await payments(payer.id)).toHaveLength(2);
    const days = (s.currentPeriodEnd!.getTime() - s.currentPeriodStart!.getTime()) / 86_400_000;
    expect(days).toBeGreaterThan(390);
    expect(days).toBeLessThan(400);
  });

  it("USD: two checkouts both paid leave one subscription that renews", async () => {
    signedIn.currency = "USD";
    const [m, y] = await Promise.all([start(), start({ owner: me, interval: "year" })]);
    const [a, b] = [`sub_${payer.id}_a`, `sub_${payer.id}_b`];
    await Promise.all([deliver("customer.subscription.created", subscriptionEvent(m, a)), deliver("customer.subscription.created", subscriptionEvent(y, b))]);
    const rows = await subs(payer.id);
    expect(rows.map((r) => r.cancelAtPeriodEnd)).toEqual([false, true]);
    expect(new Set(bachs.notRenewing.filter((id) => id === a || id === b))).toEqual(new Set([rows[1].providerSubscriptionId]));
    // The one that renews is the plan, whichever was heard from last.
    expect((await userPlan(payer.id)).subscription?.providerSubscriptionId).toBe(rows[0].providerSubscriptionId);
  });
});

it("changing seats back and forth sends Bachs every change", { timeout: 60_000 }, async () => {
  signedIn.currency = "USD";
  const ws = await workspaceOf(payer);
  const s = await start({ owner: { type: "workspace", id: ws }, interval: "month", seats: 3 });
  const id = `sub_${ws}`;
  let at = Date.now() - 60_000;
  const confirmed = (quantity: number) => deliver("customer.subscription.updated", subscriptionEvent(s, id, { quantity }), new Date((at += 1000)));
  await confirmed(3);
  bachs.changes = [];
  for (const seats of [5, 3, 5]) {
    expect(await changeTeamPlan({ workspaceId: ws, seats })).toEqual({ ok: true, data: null });
    await confirmed(seats);
  }
  expect(bachs.changes.map((c) => c.seats)).toEqual([5, 3, 5]);
});
