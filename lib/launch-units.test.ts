import { createHmac } from "crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { verifyWebhook } from "./billing/bachs";
import { currencyForCountry } from "./billing/currency";
import { addMonths, chargeFor, COLLECTION, formatMoney, monthlyEquivalent, PLANS, PRICES, priceLabel, TRIAL, yearlySaving } from "./billing/plans";
import { cronAuthorized } from "./cron/auth";
import { normaliseEmail, trialEmailHash } from "./billing/trial";
import { open, seal, signToken, verifyToken } from "./crypto-box";
import { buildIcs } from "./ics";
import { notificationText, notificationUrl, pushCategory } from "./notification-text";

describe("Bachs webhook signature (X-Bachs-Signature-V2)", () => {
  const secret = "whsec_test_secret";
  const body = JSON.stringify({ id: "evt_1", type: "customer.subscription.updated", created_at: new Date().toISOString(), organization_id: "org_1", data: {} });
  const headers = (ts: number, raw = body, key = secret) =>
    new Headers({ "x-bachs-signature-v2": `t=${ts},v1=${createHmac("sha256", key).update(`${ts}.${raw}`).digest("hex")}`, "x-bachs-timestamp": String(ts) });
  const now = () => Math.floor(Date.now() / 1000);

  it("accepts a correct, fresh signature and returns the event", () => {
    expect(verifyWebhook(body, headers(now()), secret).id).toBe("evt_1");
  });
  it("rejects a tampered body, a wrong secret, a stale timestamp and missing headers", () => {
    expect(() => verifyWebhook(body + " ", headers(now()), secret)).toThrow();
    expect(() => verifyWebhook(body, headers(now(), body, "whsec_other"), secret)).toThrow();
    expect(() => verifyWebhook(body, headers(now() - 600), secret)).toThrow();
    expect(() => verifyWebhook(body, new Headers(), secret)).toThrow();
  });
});

describe("currency by country", () => {
  it("Nigeria is NGN; anywhere else, and a missing country, is USD", () => {
    expect(currencyForCountry("NG")).toBe("NGN");
    expect(currencyForCountry("ng")).toBe("NGN");
    expect(currencyForCountry("GH")).toBe("USD");
    expect(currencyForCountry("US")).toBe("USD");
    expect(currencyForCountry(null)).toBe("USD");
    expect(currencyForCountry("")).toBe("USD");
  });
  it("NGN is prepaid, USD is a subscription", () => {
    expect(COLLECTION.NGN).toBe("prepaid");
    expect(COLLECTION.USD).toBe("subscription");
  });
});

describe("cron authentication", () => {
  it("accepts only the exact bearer secret, and nothing when no secret is set", () => {
    const prev = process.env.CRON_SECRET;
    process.env.CRON_SECRET = "a-long-enough-cron-secret-value";
    expect(cronAuthorized("Bearer a-long-enough-cron-secret-value")).toBe(true);
    expect(cronAuthorized("Bearer a-long-enough-cron-secret-valuX")).toBe(false);
    expect(cronAuthorized("a-long-enough-cron-secret-value")).toBe(false);
    expect(cronAuthorized(null)).toBe(false);
    process.env.CRON_SECRET = "short";
    expect(cronAuthorized("Bearer short")).toBe(false);
    delete process.env.CRON_SECRET;
    expect(cronAuthorized("Bearer ")).toBe(false);
    if (prev === undefined) delete process.env.CRON_SECRET;
    else process.env.CRON_SECRET = prev;
  });
});

describe("prepaid periods", () => {
  it("add calendar months, clamping to the end of a shorter month", () => {
    expect(addMonths(new Date("2027-01-15T10:00:00Z"), 1).toISOString()).toBe("2027-02-15T10:00:00.000Z");
    expect(addMonths(new Date("2027-01-31T10:00:00Z"), 1).toISOString()).toBe("2027-02-28T10:00:00.000Z");
    expect(addMonths(new Date("2027-03-01T00:00:00Z"), 12).toISOString()).toBe("2028-03-01T00:00:00.000Z");
  });
});

describe("plans", () => {
  it("prices match the agreed pricing, in both currencies (yearly = the 12-month total)", () => {
    expect(PRICES.USD).toEqual({ pro: { month: 7.99, year: 79.99 }, team: { month: 5.99, year: 59.99 } });
    expect(PRICES.NGN).toEqual({ pro: { month: 9_999, year: 99_999 }, team: { month: 7_499, year: 74_999 } });
    expect(priceLabel("pro", "month")).toBe("$7.99 / month");
    expect(priceLabel("pro", "year")).toBe("$79.99 / year");
    expect(priceLabel("team", "month")).toBe("$5.99 per seat / month");
    expect(priceLabel("team", "year")).toBe("$59.99 per seat / year");
    expect(priceLabel("pro", "year", "NGN")).toBe("₦99,999 / year");
    expect(formatMoney(99_999, "NGN")).toBe("₦99,999");
    expect(formatMoney(5, "USD")).toBe("$5");
  });
  it("yearly prices show a monthly equivalent but charge the yearly total", () => {
    expect(monthlyEquivalent(79.99, "year", "USD")).toBe(6.67);
    expect(monthlyEquivalent(59.99, "year", "USD")).toBe(5);
    expect(monthlyEquivalent(99_999, "year", "NGN")).toBe(8_333);
    expect(monthlyEquivalent(74_999, "year", "NGN")).toBe(6_250);
    expect(monthlyEquivalent(7.99, "month", "USD")).toBe(7.99);
  });
  it("a checkout charges the period's price x seats, rounded to the currency", () => {
    expect(chargeFor("USD", "pro", "month")).toBe(7.99);
    expect(chargeFor("USD", "pro", "year")).toBe(79.99);
    expect(chargeFor("USD", "team", "month", 3)).toBe(17.97);
    expect(chargeFor("USD", "team", "year", 3)).toBe(179.97);
    expect(chargeFor("NGN", "pro", "year")).toBe(99_999);
    expect(chargeFor("NGN", "team", "year", 2)).toBe(149_998);
    expect(chargeFor("NGN", "team", "month", 0)).toBe(7_499);
    expect(yearlySaving("USD")).toBe(17);
    expect(yearlySaving("USD", "team")).toBe(17);
    expect(yearlySaving("NGN")).toBe(17);
    expect(yearlySaving("NGN", "team")).toBe(17);
  });
  it("recording allowances are the costed ones", () => {
    expect(PLANS.free.limits.recordingHoursPerMonth).toBe(2);
    expect(PLANS.pro.limits.recordingHoursPerMonth).toBe(10);
    expect(PLANS.team.limits.recordingHoursPerMonth).toBe(5);
  });
  it("the trial is seven days and off until an eligibility date is configured", () => {
    expect(TRIAL.days).toBe(7);
    const prev = process.env.TRIAL_ELIGIBLE_FROM;
    delete process.env.TRIAL_ELIGIBLE_FROM;
    expect(TRIAL.eligibleFrom()).toBeNull();
    process.env.TRIAL_ELIGIBLE_FROM = "not a date";
    expect(TRIAL.eligibleFrom()).toBeNull();
    process.env.TRIAL_ELIGIBLE_FROM = "2027-01-15T00:00:00Z";
    expect(TRIAL.eligibleFrom()?.toISOString()).toBe("2027-01-15T00:00:00.000Z");
    if (prev === undefined) delete process.env.TRIAL_ELIGIBLE_FROM;
    else process.env.TRIAL_ELIGIBLE_FROM = prev;
  });
});

describe("trial email normalisation (one trial per inbox)", () => {
  it("folds case, +tags and Gmail dots to the same inbox", () => {
    expect(normaliseEmail("A.Da+trial@GoogleMail.com")).toBe("ada@gmail.com");
    expect(trialEmailHash("a.d.a@gmail.com")).toBe(trialEmailHash("ADA+2@gmail.com"));
  });
  it("keeps dots for other providers", () => {
    expect(normaliseEmail("a.da@company.com")).toBe("a.da@company.com");
    expect(trialEmailHash("a.da@company.com")).not.toBe(trialEmailHash("ada@company.com"));
  });
});

describe("crypto-box", () => {
  let prev: string | undefined;
  beforeAll(() => {
    prev = process.env.CALENDAR_TOKEN_KEY;
    process.env.CALENDAR_TOKEN_KEY = "test-key-that-is-long-enough-for-aes-256-gcm";
  });
  afterAll(() => {
    if (prev === undefined) delete process.env.CALENDAR_TOKEN_KEY;
    else process.env.CALENDAR_TOKEN_KEY = prev;
  });

  it("round-trips and uses a fresh IV each time", () => {
    const a = seal("refresh-token");
    expect(a).not.toBe(seal("refresh-token"));
    expect(open(a)).toBe("refresh-token");
  });
  it("detects tampering", () => {
    const [v, iv, tag, ct] = seal("x").split(".");
    expect(() => open([v, iv, tag, ct.slice(0, -2) + (ct.endsWith("A") ? "B" : "A") + ct.slice(-1)].join("."))).toThrow();
  });
  it("signed state tokens verify, expire and reject edits", () => {
    const t = signToken({ u: "user_1", p: "google" }, 60_000);
    expect(verifyToken<{ u: string }>(t)?.u).toBe("user_1");
    expect(verifyToken(signToken({ u: "user_1" }, -1))).toBeNull();
    const [body, sig] = t.split(".");
    const forged = Buffer.from(JSON.stringify({ u: "user_2", p: "google", exp: Date.now() + 60_000 })).toString("base64url");
    expect(verifyToken(`${forged}.${sig}`)).toBeNull();
    expect(verifyToken(`${body}.`)).toBeNull();
  });
});

describe("ics", () => {
  const base = {
    meetingId: "abc-123",
    sequence: 2,
    title: "Design review, Q1; final",
    url: "https://syntra.example/meeting/abc-defg-hij",
    start: new Date("2027-01-20T14:00:00Z"),
    durationMinutes: 45,
    organizer: { name: "Ada", email: "ada@example.com" },
    attendees: [{ email: "bo@example.com", name: "Bo" }],
  };
  it("builds a REQUEST with a stable UID, sequence and escaped text", () => {
    const ics = buildIcs({ ...base, method: "REQUEST" }, new Date("2027-01-01T00:00:00Z"));
    expect(ics).toContain("METHOD:REQUEST");
    expect(ics).toContain("UID:abc-123@syntra");
    expect(ics).toContain("SEQUENCE:2");
    expect(ics).toContain("DTSTART:20270120T140000Z");
    expect(ics).toContain("DTEND:20270120T144500Z");
    expect(ics).toContain("SUMMARY:Design review\\, Q1\\; final");
    expect(ics).toContain("STATUS:CONFIRMED");
    expect(ics.split("\r\n").every((l) => Buffer.byteLength(l, "utf8") <= 75)).toBe(true);
  });
  it("builds a CANCEL for the same event", () => {
    const ics = buildIcs({ ...base, sequence: 3, method: "CANCEL" });
    expect(ics).toContain("METHOD:CANCEL");
    expect(ics).toContain("UID:abc-123@syntra");
    expect(ics).toContain("STATUS:CANCELLED");
  });
});

describe("notification text", () => {
  it("covers the launch notification types with a destination", () => {
    expect(notificationText("payment_failed", { planName: "Pro" })).toMatch(/Pro/);
    expect(notificationUrl("payment_failed", { workspaceId: "org_1" })).toBe("/workspaces/org_1/settings#billing");
    expect(notificationUrl("meeting_invitation", { code: "abc-defg-hij" })).toBe("/meeting/abc-defg-hij");
    expect(notificationUrl("calendar_disconnected", {})).toBe("/settings#calendar");
    expect(pushCategory("new_message")).toBe("chat");
    expect(pushCategory("trial_ending")).toBe("account");
  });
});
