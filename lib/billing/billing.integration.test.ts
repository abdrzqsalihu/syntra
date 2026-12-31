import { and, eq, inArray, like, or, sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { db } from "@/lib/db/client";
import { billingTransactions, emailLog, invitations, notifications, processedWebhookEvents, subscriptions, trialClaims, users, workspaceMembers, workspaces } from "@/lib/db/schema";
import { receiveWebhook } from "@/lib/webhook-inbox";

import { handleBachsEvent, prepaidSubscriptionId } from "./bachs-events";
import { assertCanAddMember, EntitlementError, subscriptionIsLive, userPlan, workspacePlan } from "./entitlements";
import { addMonths } from "./plans";
import { closeEndedPrepaid, reconcileSubscriptions } from "./reconcile";
import { maybeStartTrial, trialEmailHash } from "./trial";

// Outside production the client keeps a single connection, which would run
// "simultaneous" payments one after another and hide a race. Use the
// production pool here. (Runs before the imports above.)
vi.hoisted(() => Object.assign(process.env, { NODE_ENV: "production" }));

// What Bachs answers when the hourly job asks about a USD subscription.
const remote = vi.hoisted(() => ({ fetch: async (id: string): Promise<unknown> => { throw new Error(`unexpected fetch of ${id}`); } }));
vi.mock("./bachs", async (original) => ({ ...(await original<typeof import("./bachs")>()), bachsConfigured: () => true, fetchSubscription: (id: string) => remote.fetch(id) }));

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
const racers: string[] = [];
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
  const owners = [owner, ws, ws2, ...racers];
  await db.delete(processedWebhookEvents).where(like(processedWebhookEvents.id, `evt_${run}%`));
  await db.delete(billingTransactions).where(inArray(billingTransactions.ownerId, owners));
  await db.delete(subscriptions).where(inArray(subscriptions.ownerId, owners));
  await db.delete(emailLog).where(or(like(emailLog.toEmail, `${run}%`), like(emailLog.dedupeKey, `%${run}%`)));
  await db.delete(notifications).where(inArray(notifications.userId, [owner, member]));
  await db.delete(invitations).where(inArray(invitations.workspaceId, [ws, ws2]));
  await db.delete(workspaceMembers).where(inArray(workspaceMembers.workspaceId, [ws, ws2]));
  await db.delete(workspaces).where(inArray(workspaces.id, [ws, ws2]));
  await db.delete(trialClaims).where(inArray(trialClaims.emailHash, [trialEmailHash(`${run}.trial@gmail.com`)]));
  await db.delete(users).where(inArray(users.id, [owner, member, `${run}-t1`, `${run}-t2`, ...racers]));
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

describe("Bachs NGN prepaid payments arriving at the same moment", () => {
  /** A new owner, so every test starts without a subscription row (there is nothing to row-lock on a first payment). */
  const racer = (type: "user" | "workspace" = "user") => {
    const o = { ownerType: type, ownerId: `${run}-race${racers.length}` };
    racers.push(o.ownerId);
    return o;
  };
  const row = async (o: { ownerType: "user" | "workspace"; ownerId: string }) =>
    (await db.select().from(subscriptions).where(eq(subscriptions.providerSubscriptionId, prepaidSubscriptionId(o))))[0];
  const paidCount = async (o: { ownerId: string }) =>
    (await db.select().from(billingTransactions).where(and(eq(billingTransactions.ownerId, o.ownerId), eq(billingTransactions.status, "paid")))).length;
  const months = (r: { currentPeriodStart: Date | null; currentPeriodEnd: Date | null }) => {
    for (let n = 0; n <= 12; n++) {
      // Month by month, as payments are applied: a period begun on the 31st settles on the shorter month's last day.
      let end = r.currentPeriodStart!;
      for (let i = 0; i < n; i++) end = addMonths(end, 1);
      if (end.getTime() === r.currentPeriodEnd!.getTime()) return n;
    }
    return -1;
  };

  it("three paid months give three months: one running, then two at once", async () => {
    const o = racer();
    await handleBachsEvent(prepaidEvent(`chk_${o.ownerId}_1`, proMeta(o), "9999.00"));
    await Promise.all([2, 3].map((n) => handleBachsEvent(prepaidEvent(`chk_${o.ownerId}_${n}`, proMeta(o), "9999.00"))));
    expect(await paidCount(o)).toBe(3);
    expect(months(await row(o))).toBe(3);
  });

  it("five first payments at once, before any subscription exists, all count", async () => {
    const o = racer();
    await Promise.all([1, 2, 3, 4, 5].map((n) => handleBachsEvent(prepaidEvent(`chk_${o.ownerId}_${n}`, proMeta(o), "9999.00"))));
    expect(await paidCount(o)).toBe(5);
    expect(months(await row(o))).toBe(5);
  });

  it("two seat top-ups at once add up", async () => {
    const o = racer("workspace");
    const team = proMeta({ ...o, plan: "team", seats: "2", expectedAmount: "14998.00" });
    await handleBachsEvent(prepaidEvent(`chk_${o.ownerId}_1`, team, "14998.00"));
    const more = { ...team, kind: "prepaid_seats", seats: "3" };
    await Promise.all([2, 3].map((n) => handleBachsEvent(prepaidEvent(`chk_${o.ownerId}_${n}`, more, "14998.00"))));
    expect((await row(o)).seats).toBe(8);
  });

  it("duplicates in the crowd grant nothing extra, by event id or by checkout id", async () => {
    const o = racer();
    const a = prepaidEvent(`chk_${o.ownerId}_a`, proMeta(o), "9999.00");
    const b = prepaidEvent(`chk_${o.ownerId}_b`, proMeta(o), "9999.00");
    const aAgain = prepaidEvent(`chk_${o.ownerId}_a`, proMeta(o), "9999.00"); // same checkout, new event id
    const outcomes = await Promise.all([a, b, a, aAgain, b].map((e) => receiveWebhook("bachs", e.id, e, handleBachsEvent)));
    expect(outcomes).not.toContain("failed");
    expect(await receiveWebhook("bachs", a.id, a, handleBachsEvent)).toBe("duplicate"); // redelivered later
    expect(await paidCount(o)).toBe(2);
    expect(months(await row(o))).toBe(2);
  });

  it("a failed delivery leaves no trace, and its retry applies the payment once", async () => {
    const o = racer("workspace");
    const team = proMeta({ ...o, plan: "team", seats: "2", expectedAmount: "14998.00" });
    const topUp = prepaidEvent(`chk_${o.ownerId}_up`, { ...team, kind: "prepaid_seats", seats: "1" }, "14998.00");
    // Arrives before the purchase it adds to: refused, and rolled back with its payment row.
    expect(await receiveWebhook("bachs", topUp.id, topUp, handleBachsEvent)).toBe("failed");
    expect(await paidCount(o)).toBe(0);
    await handleBachsEvent(prepaidEvent(`chk_${o.ownerId}_1`, team, "14998.00"));
    const outcomes = await Promise.all([1, 2].map(() => receiveWebhook("bachs", topUp.id, topUp, handleBachsEvent)));
    expect(outcomes.filter((x) => x === "processed")).toHaveLength(1);
    expect(await paidCount(o)).toBe(2);
    expect((await row(o)).seats).toBe(3);
  });
});

describe("renewals and the hourly job at the same moment", { timeout: 60_000 }, () => {
  type Owner = { ownerType: "user" | "workspace"; ownerId: string };
  const HOUR = DAY / 24;
  const byId = (id: string) => eq(subscriptions.providerSubscriptionId, id);
  const read = async (id: string) => (await db.select().from(subscriptions).where(byId(id)))[0];
  const pay = (o: Owner, n: string) => handleBachsEvent(prepaidEvent(`chk_${o.ownerId}_${n}`, proMeta(o), "9999.00"));
  const endings = async (id: string) => (await db.select().from(emailLog).where(like(emailLog.dedupeKey, `prepaid_ended:${id}%`))).length;

  /** A new Pro user with one paid month that ends at `end`. */
  const paidUntil = async (end: Date) => {
    const o: Owner = { ownerType: "user", ownerId: `${run}-race${racers.length}` };
    racers.push(o.ownerId);
    await db.insert(users).values({ id: o.ownerId, name: "Racer", email: `${o.ownerId}@example.test` });
    await pay(o, "1");
    const id = prepaidSubscriptionId(o);
    await db.update(subscriptions).set({ currentPeriodStart: new Date(end.getTime() - 30 * DAY), currentPeriodEnd: end }).where(byId(id));
    return { o, id };
  };

  /**
   * Fixes the order without timing: the subscription row is held on another
   * connection, each step starts only once Postgres reports the one before it
   * waiting (directly or behind another), and then the row is let go.
   */
  const inOrder = async (id: string, steps: (() => Promise<unknown>)[]) => {
    const running: Promise<unknown>[] = [];
    await db.transaction(async (tx) => {
      const [{ pid }] = await tx.execute<{ pid: number }>(sql`SELECT pg_backend_pid() AS pid`);
      await tx.select().from(subscriptions).where(byId(id)).for("update");
      for (const step of steps) {
        const p = step();
        p.catch(() => {}); // reported by Promise.all below
        running.push(p);
        await vi.waitFor(
          async () => {
            const [{ n }] = await db.execute<{ n: number }>(sql`
              WITH RECURSIVE waiting AS (
                SELECT ${pid}::int AS pid
                UNION
                SELECT a.pid FROM pg_stat_activity a JOIN waiting w ON w.pid = ANY (pg_blocking_pids(a.pid))
              ) SELECT count(*)::int - 1 AS n FROM waiting`);
            expect(n).toBe(running.length);
          },
          { timeout: 15_000, interval: 50 }
        );
      }
    });
    await Promise.all(running);
  };

  it("payment first: the job waits for it and leaves the renewed period alone", async () => {
    const { o, id } = await paidUntil(new Date(Date.now() - HOUR));
    await inOrder(id, [() => pay(o, "2"), () => closeEndedPrepaid()]);
    const r = await read(id);
    expect(r).toMatchObject({ status: "active", endedAt: null });
    expect(r.currentPeriodEnd!.getTime()).toBeGreaterThan(Date.now() + 27 * DAY);
    expect((await userPlan(o.ownerId)).plan).toBe("pro");
    expect(await endings(id)).toBe(0);
  });

  it("job first: the payment waits for it and starts a new period", async () => {
    const { o, id } = await paidUntil(new Date(Date.now() - HOUR));
    await inOrder(id, [() => closeEndedPrepaid(), () => pay(o, "2")]);
    const r = await read(id);
    expect(r).toMatchObject({ status: "active", endedAt: null });
    expect(r.currentPeriodEnd!.getTime()).toBeGreaterThan(Date.now() + 27 * DAY);
    expect((await userPlan(o.ownerId)).plan).toBe("pro");
    expect(await endings(id)).toBe(1); // it had ended when the job ran
  });

  it("a renewal paid just before the end, still committing when the job runs just after it, extends the period", async () => {
    const end = new Date(Date.now() + HOUR);
    const { o, id } = await paidUntil(end);
    try {
      await inOrder(id, [
        () => (vi.setSystemTime(end.getTime() - 1), pay(o, "2")),
        () => (vi.setSystemTime(end.getTime() + 1), closeEndedPrepaid()),
      ]);
    } finally {
      vi.useRealTimers();
    }
    const r = await read(id);
    expect(r).toMatchObject({ status: "active", endedAt: null });
    expect(r.currentPeriodEnd!.getTime()).toBe(addMonths(end, 1).getTime());
  });

  it("a period still running is left alone; one that ended is closed once, however many jobs run", async () => {
    const live = await paidUntil(new Date(Date.now() + HOUR));
    const end = new Date(Date.now() - HOUR);
    const done = await paidUntil(end);
    await inOrder(done.id, [1, 2, 3].map(() => () => closeEndedPrepaid()));
    const closed = await read(done.id);
    expect(closed.status).toBe("canceled");
    expect(closed.endedAt!.getTime()).toBe(end.getTime());
    expect((await userPlan(done.o.ownerId)).plan).toBe("free");
    await closeEndedPrepaid();
    expect(await read(done.id)).toEqual(closed);
    expect(await endings(done.id)).toBe(1);
    expect(await read(live.id)).toMatchObject({ status: "active", endedAt: null });

    // Paying again after it closed starts over, and later runs leave that alone.
    await pay(done.o, "2");
    await Promise.all([closeEndedPrepaid(), closeEndedPrepaid()]);
    expect(await read(done.id)).toMatchObject({ status: "active", endedAt: null });
  });

  /** A USD Team subscription last heard of long ago, so the job picks it first. */
  const overdueUsd = async () => {
    const ownerId = `${run}-race${racers.length}`;
    racers.push(ownerId);
    const id = `sub_${ownerId}`;
    const event = (at: Date, over: Record<string, unknown> = {}) =>
      subEvent(at, { subscription_id: id, metadata: { kind: "subscription", ownerType: "workspace", ownerId, plan: "team", interval: "month" }, ...over });
    await handleBachsEvent(event(new Date("2020-01-01"), { current_period_end: new Date(Date.now() - DAY).toISOString() }));
    return { id, event };
  };

  it("USD: a renewal that lands while the job is asking Bachs survives a 'not found' answer; a real one still ends the plan", async () => {
    const { id, event } = await overdueUsd();
    remote.fetch = async (asked) => {
      expect(asked).toBe(id);
      await handleBachsEvent(event(new Date()));
      return null;
    };
    await reconcileSubscriptions(1);
    expect(await read(id)).toMatchObject({ status: "active", endedAt: null });

    const gone = await overdueUsd();
    remote.fetch = async (asked) => (expect(asked).toBe(gone.id), null);
    await reconcileSubscriptions(1);
    expect((await read(gone.id)).status).toBe("canceled");
    expect((await read(gone.id)).endedAt).not.toBeNull();
  });

  it("USD: an older 'canceled' that waited behind a newer renewal doesn't overwrite it", async () => {
    const { id, event } = await overdueUsd();
    const older = event(new Date(Date.now() - HOUR), { status: "canceled" });
    await inOrder(id, [() => handleBachsEvent(event(new Date())), () => handleBachsEvent(older)]);
    expect(await read(id)).toMatchObject({ status: "active", endedAt: null });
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
