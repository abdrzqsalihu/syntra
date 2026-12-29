import { eq } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

import { db } from "@/lib/db";
import { emailLog } from "@/lib/db/schema";
import { outbox } from "@/lib/test/outbox";

import { sendTransactionalEmail } from "./resend";

/**
 * Even with a real-looking RESEND_API_KEY, tests never reach Resend: the SDK
 * is replaced in lib/test/setup.ts and the message lands in the outbox.
 */

const run = `email-${Date.now()}`;
const to = `${run}@example.test`;

beforeEach(() => {
  vi.stubEnv("RESEND_API_KEY", "re_test_not_a_real_key");
  outbox.clear();
});

afterAll(async () => {
  vi.unstubAllEnvs();
  await db.delete(emailLog).where(eq(emailLog.toEmail, to));
});

describe("email in tests", () => {
  it("records the rendered email instead of sending it, and marks the log row sent", async () => {
    await sendTransactionalEmail({
      dedupeKey: `${run}-invite`,
      toEmail: to,
      type: "notice",
      payload: {
        subject: "Invitation: Planning",
        heading: "You're invited",
        paragraphs: ["Planning, Tue 5 Jan"],
        ctaLabel: "Open meeting",
        ctaUrl: "https://example.test/meeting/abc",
        ics: { method: "REQUEST", content: "BEGIN:VCALENDAR\r\nEND:VCALENDAR\r\n" },
      },
    });

    const sent = outbox.emailsTo(to);
    expect(sent).toHaveLength(1);
    expect(sent[0].subject).toBe("Invitation: Planning");
    expect(sent[0].attachments?.[0]).toMatchObject({ filename: "invite.ics" });
    expect(String(sent[0].attachments?.[0].contentType)).toContain("method=REQUEST");

    const [row] = await db.select().from(emailLog).where(eq(emailLog.dedupeKey, `${run}-invite`));
    expect(row.status).toBe("sent");
    expect(row.providerMessageId).toMatch(/^test_email_/);
  });

  it("a provider error is recorded as failed, not thrown", async () => {
    outbox.failNextEmail = { name: "validation_error", message: "simulated" };
    await sendTransactionalEmail({
      dedupeKey: `${run}-fail`,
      toEmail: to,
      type: "notice",
      payload: { subject: "x", heading: "x", paragraphs: [] },
    });
    const [row] = await db.select().from(emailLog).where(eq(emailLog.dedupeKey, `${run}-fail`));
    expect(row.status).toBe("failed");
    expect(row.lastError).toContain("simulated");
    expect(outbox.emails).toHaveLength(0);
  });

  it("direct calls to provider APIs are blocked", async () => {
    await expect(fetch("https://api.resend.com/emails", { method: "POST" })).rejects.toThrow(/must not call api\.resend\.com/);
    await expect(fetch("https://sandbox-api.bachs.io/v1/subscriptions")).rejects.toThrow(/must not call/);
  });
});
