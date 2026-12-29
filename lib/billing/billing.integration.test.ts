import { and, eq, inArray, like, or } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { db } from "@/lib/db/client";
import { billingTransactions, emailLog, invitations, notifications, subscriptions, trialClaims, users, workspaceMembers, workspaces } from "@/lib/db/schema";

import { handleBachsEvent, prepaidSubscriptionId } from "./bachs-events";
import { assertCanAddMember, EntitlementError, subscriptionIsLive, userPlan, workspacePlan } from "./entitlements";
import { closeEndedPrepaid } from "./reconcile";
import { maybeStartTrial, trialEmailHash } from "./trial";

/**
 * Billing against a real (test) database: Bachs webhook mirroring for USD
 * subscriptions (including out-of-order delivery), NGN prepaid periods
 * (applied once per checkout, stacked, amount-checked, closed when they end),
 * the entitlements they produce, and the trial's one-per-inbox rule.
 * Email is the test outbox (lib/test/setup.ts), never Resend.
 */

const run = `billing-${Date.now()}`;
const owner = `${run}-owner`;
const member = `${run}-member`;
const ws = `${run}-ws`;
const ws2 = `${run}-ws2`;
const subId = `sub_${run}`;
const DAY = 86_400_000;
const productEnv = {
  BACHS_PRODUCT_TEAM_MONTH: `prod_${run}_team_m`,
  BACHS_PRODUCT_TEAM_YEAR: `prod_${run}_team_y`,
  BACHS_PRODUCT_PRO_MONTH: `prod_${run}_pro_m`,
  BACHS_PRODUCT_PRO_YEAR: `prod_${run}_pro_y`,
};
const saved: Record<string, string | undefined> = {};
let seq = 0;

function subEvent(at: Date, over: Record<string, unknown> = {}, type = "customer.subscription.updated") {
  return {
    id: `evt_${run}_${++seq}`,
    type,
    created_at: at.toISOString(),
    organization_id: "org_test",
    data: {
      subscription_id: subId,
      customer: { customer_id: `cust_${run}`, email: `${owner}@example.test` },
      product_id: productEnv.BACHS_PRODUCT_TEAM_MONTH,
      status: "active",
      currency: "USD",
      amount: "17.97",
      quantity: 3,
      current_period_start: new Date().toISOString(),
      current_period_end: new Date(Date.now() + 30 * DAY).toISOString(),
      cancel_at_period_end: false,
      canceled_at: null,
      metadata: { kind: "subscription", ownerType: "workspace", ownerId: ws, plan: "team", interval: "month", seats: "3", currency: "USD", requestedBy: owner },
      ...over,
    },
  };
}

function prepaidEvent(checkoutId: string, meta: Record<string, string>, amount: string, currency = "NGN") {
  return {
    id: `evt_${run}_${++seq}`,
    type: "checkout.completed",
    created_at: new Date().toISOString(),
    organization_id: "org_test",
    data: {
      checkout_id: checkoutId,
      status: "completed",
      mode: "payment",
      payment_status: "paid",
      amount,
      currency,
      customer: { id: `cust_${run}_ngn`, email: `${owner}@example.test` },
      charge: { id: `ch_${checkoutId}`, customer_id: `cust_${run}_ngn`, amount, currency },
      metadata: meta,
      completed_at: new Date().toISOString(),
    },
  };
}

const proMeta = (over: Record<string, string> = {}) => ({
  kind: "prepaid",
  ownerType: "user",
  ownerId: owner,
  plan: "pro",
  interval: "month",
  seats: "1",
  currency: "NGN",
  requestedBy: owner,
  expectedAmount: "9999.00",
  months: "1",
  ...over,
});

beforeAll(async () => {
  for (const [k, v] of Object.entries(productEnv)) {
    saved[k] = process.env[k];
    process.env[k] = v;
  }
  saved.TRIAL_ELIGIBLE_FROM = process.env.TRIAL_ELIGIBLE_FROM;
  await db.insert(users).values([
    { id: owner, name: "Owner", email: `${owner}@example.test` },
    { id: member, name: "Member", email: `${member}@example.test` },
  ]);
  await db.insert(workspaces).values([
    { id: ws, name: "Billing test", createdBy: owner },
    { id: ws2, name: "Billing test NGN", createdBy: owner },
  ]);
  await db.insert(workspaceMembers).values([
    { workspaceId: ws, userId: owner, role: "owner" },
    { workspaceId: ws, userId: member, role: "member" },
    { workspaceId: ws2, userId: owner, role: "owner" },
  ]);
});

afterAll(async () => {
  for (const [k, v] of Object.entries(saved)) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
  const owners = [owner, ws, ws2];
  await db.delete(billingTransactions).where(inArray(billingTransactions.ownerId, owners));
  await db.delete(subscriptions).where(inArray(subscriptions.ownerId, owners));
  await db.delete(emailLog).where(or(like(emailLog.toEmail, `${run}%`), like(emailLog.dedupeKey, `%${run}%`)));
  await db.delete(notifications).where(inArray(notifications.userId, [owner, member]));
  await db.delete(invitations).where(inArray(invitations.workspaceId, [ws, ws2]));
  await db.delete(workspaceMembers).where(inArray(workspaceMembers.workspaceId, [ws, ws2]));
  await db.delete(workspaces).where(inArray(workspaces.id, [ws, ws2]));
  await db.delete(trialClaims).where(inArray(trialClaims.emailHash, [trialEmailHash(`${run}.trial@gmail.com`)]));
  await db.delete(users).where(inArray(users.id, [owner, member, `${run}-t1`, `${run}-t2`]));
});

const subRow = async () => (await db.select().from(subscriptions).where(eq(subscriptions.providerSubscriptionId, subId)))[0];

describe("Bachs USD subscription → subscriptions → entitlements", () => {
  it("a Team subscription event gives the workspace Team limits sized to its seats", async () => {
    await handleBachsEvent(subEvent(new Date(Date.now() - 1000), {}, "customer.subscription.created"));
    const wp = await workspacePlan(ws);
    expect(wp.plan).toBe("team");
    expect(wp.seats).toBe(3);
    expect(wp.limits.workspaceMembers).toBe(3);
    const row = await subRow();
    expect(row.provider).toBe("bachs");
    expect(row.providerCustomerId).toBe(`cust_${run}`);
  });

  it("an older event arriving late doesn't overwrite newer state", async () => {
    await handleBachsEvent(subEvent(new Date(Date.now() - 60_000), { quantity: 9 }));
    expect((await subRow()).seats).toBe(3);
  });

  it("seat limit counts members plus pending invitations", async () => {
    await expect(assertCanAddMember(ws, 1)).resolves.toBeTruthy(); // 2 members + 1 = 3 seats
    await expect(assertCanAddMember(ws, 2)).rejects.toBeInstanceOf(EntitlementError);
  });

  it("invoice.paid is billing history in minor units, and a late failure never overrides a payment", async () => {
    const inv = {
      invoice_id: `inv_${run}`,
      subscription: { subscription_id: subId },
      customer: { customer_id: `cust_${run}` },
      status: "paid",
      currency: "usd",
      total: "17.97",
      amount_paid: "17.97",
      created_at: new Date().toISOString(),
    };
    await handleBachsEvent({ id: `evt_${run}_${++seq}`, type: "invoice.paid", created_at: new Date().toISOString(), data: inv });
    await handleBachsEvent({ id: `evt_${run}_${++seq}`, type: "invoice.payment_failed", created_at: new Date().toISOString(), data: { ...inv, status: "open", amount_remaining: "17.97" } });
    const [t] = await db.select().from(billingTransactions).where(eq(billingTransactions.providerTransactionId, `inv_${run}`));
    expect(t).toMatchObject({ ownerType: "workspace", ownerId: ws, status: "paid", total: 1797, currency: "USD" });
  });

  it("cancel at period end keeps the plan; deletion ends it", async () => {
    await handleBachsEvent(subEvent(new Date(), { cancel_at_period_end: true }));
    expect((await subRow()).cancelAtPeriodEnd).toBe(true);
    expect((await workspacePlan(ws)).plan).toBe("team");

    await handleBachsEvent(subEvent(new Date(Date.now() + 1000), { status: "canceled", canceled_at: new Date(Date.now() - 1000).toISOString() }, "customer.subscription.deleted"));
    const row = await subRow();
    expect(row.status).toBe("canceled");
    expect(subscriptionIsLive(row)).toBe(false);
    expect((await workspacePlan(ws)).plan).toBe("free");
  });

  it("past-due keeps the plan only inside the grace period; unpaid ends access", () => {
    const now = new Date();
    expect(subscriptionIsLive({ status: "past_due", pastDueSince: new Date(now.getTime() - 2 * DAY), currentPeriodEnd: null }, now)).toBe(true);
    expect(subscriptionIsLive({ status: "past_due", pastDueSince: new Date(now.getTime() - 30 * DAY), currentPeriodEnd: null }, now)).toBe(false);
    expect(subscriptionIsLive({ status: "paused", pastDueSince: null, currentPeriodEnd: new Date(now.getTime() + DAY) }, now)).toBe(false);
  });
});

describe("Bachs NGN prepaid periods", () => {
  const prepaidRow = async (o: { ownerType: "user" | "workspace"; ownerId: string }) =>
    (await db.select().from(subscriptions).where(eq(subscriptions.providerSubscriptionId, prepaidSubscriptionId(o))))[0];

  it("a paid checkout gives Pro for a month, with no renewal", async () => {
    await handleBachsEvent(prepaidEvent(`chk_${run}_1`, proMeta(), "9999.00"));
    expect((await userPlan(owner)).plan).toBe("pro");
    const row = await prepaidRow({ ownerType: "user", ownerId: owner });
    expect(row.provider).toBe("bachs_prepaid");
    expect(row.cancelAtPeriodEnd).toBe(true);
    const days = (row.currentPeriodEnd!.getTime() - Date.now()) / DAY;
    expect(days).toBeGreaterThan(27);
    expect(days).toBeLessThan(32);
  });

  it("the same checkout delivered again (new event id) is applied once", async () => {
    const before = (await prepaidRow({ ownerType: "user", ownerId: owner })).currentPeriodEnd!.getTime();
    await handleBachsEvent(prepaidEvent(`chk_${run}_1`, proMeta(), "9999.00"));
    expect((await prepaidRow({ ownerType: "user", ownerId: owner })).currentPeriodEnd!.getTime()).toBe(before);
  });

  it("renewing stacks the new period after the current one", async () => {
    const before = (await prepaidRow({ ownerType: "user", ownerId: owner })).currentPeriodEnd!;
    await handleBachsEvent(prepaidEvent(`chk_${run}_2`, proMeta(), "9999.00"));
    const after = (await prepaidRow({ ownerType: "user", ownerId: owner })).currentPeriodEnd!;
    const gain = (after.getTime() - before.getTime()) / DAY;
    expect(gain).toBeGreaterThanOrEqual(28);
    expect(gain).toBeLessThanOrEqual(31);
  });

  it("an underpayment or the wrong currency is recorded for review and grants nothing", async () => {
    const before = (await prepaidRow({ ownerType: "user", ownerId: owner })).currentPeriodEnd!.getTime();
    await handleBachsEvent(prepaidEvent(`chk_${run}_3`, proMeta(), "1200.00"));
    await handleBachsEvent(prepaidEvent(`chk_${run}_4`, proMeta(), "9999.00", "USD"));
    expect((await prepaidRow({ ownerType: "user", ownerId: owner })).currentPeriodEnd!.getTime()).toBe(before);
    const rows = await db.select().from(billingTransactions).where(inArray(billingTransactions.providerTransactionId, [`chk_${run}_3`, `chk_${run}_4`]));
    expect(rows.map((r) => r.status)).toEqual(["review", "review"]);
  });

  it("Team: seats bought, then topped up for the rest of the period", async () => {
    const meta = { ...proMeta(), ownerType: "workspace", ownerId: ws2, plan: "team", seats: "2", expectedAmount: "14998.00" };
    await handleBachsEvent(prepaidEvent(`chk_${run}_t1`, meta, "14998.00"));
    expect((await workspacePlan(ws2)).seats).toBe(2);
    await handleBachsEvent(prepaidEvent(`chk_${run}_t2`, { ...meta, kind: "prepaid_seats", seats: "1", expectedAmount: "7499.00" }, "7499.00"));
    const wp = await workspacePlan(ws2);
    expect(wp.seats).toBe(3);
    expect(wp.limits.workspaceMembers).toBe(3);
  });

  it("a period that has ended stops counting at once and is closed by the hourly job", async () => {
    const id = prepaidSubscriptionId({ ownerType: "workspace", ownerId: ws2 });
    await db.update(subscriptions).set({ currentPeriodEnd: new Date(Date.now() - 1000) }).where(eq(subscriptions.providerSubscriptionId, id));
    // Team access ends with the period; the workspace falls back to its owner's own plan (Pro from the earlier tests).
    const after = await workspacePlan(ws2);
    expect(after.plan).not.toBe("team");
    expect(after.source).toBe("owner");
    await closeEndedPrepaid();
    const [row] = await db.select().from(subscriptions).where(and(eq(subscriptions.providerSubscriptionId, id)));
    expect(row.status).toBe("canceled");
    expect(row.endedAt).not.toBeNull();
    const mails = await db.select().from(emailLog).where(like(emailLog.dedupeKey, `prepaid_ended:${id}%`));
    expect(mails).toHaveLength(1);
  });
});

describe("trial", () => {
  it("starts once per inbox, only for accounts created after the eligibility date", async () => {
    process.env.TRIAL_ELIGIBLE_FROM = new Date(Date.now() - DAY).toISOString();
    const t1 = `${run}-t1`;
    const t2 = `${run}-t2`;
    await db.insert(users).values([
      { id: t1, name: "T1", email: `${run}.trial@gmail.com` },
      { id: t2, name: "T2", email: `${run}trial+again@gmail.com` },
    ]);
    expect(await maybeStartTrial(t1, `${run}.trial@gmail.com`, new Date(Date.now() - 2 * DAY))).toBe(false); // created before eligibility
    expect(await maybeStartTrial(t1, `${run}.trial@gmail.com`, new Date())).toBe(true);
    expect((await userPlan(t1)).plan).toBe("trial");
    expect(await maybeStartTrial(t1, `${run}.trial@gmail.com`, new Date())).toBe(false); // idempotent
    // Same Gmail inbox (dots and +tag removed): no second trial, even on a new account.
    expect(await maybeStartTrial(t2, `${run}trial+again@gmail.com`, new Date())).toBe(false);
    expect((await userPlan(t2)).plan).toBe("free");
  });
});
