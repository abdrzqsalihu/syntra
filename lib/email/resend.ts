import "server-only";

import { and, eq, lt, or } from "drizzle-orm";
import { Resend } from "resend";

import { db } from "@/lib/db";
import { emailLog } from "@/lib/db/schema";

import {
  meetingMissedEmail,
  meetingReminderEmail,
  noticeEmail,
  recordingReadyEmail,
  type MeetingEmailPayload,
  type NoticeEmailPayload,
  type RecordingEmailPayload,
} from "./templates";

export type EmailType = "meeting_reminder" | "meeting_missed" | "recording_ready" | "notice";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const TEMPLATES: Record<EmailType, (payload: any) => { subject: string; html: string; text: string }> = {
  meeting_reminder: (p: MeetingEmailPayload) => meetingReminderEmail(p),
  meeting_missed: (p: MeetingEmailPayload) => meetingMissedEmail(p),
  recording_ready: (p: RecordingEmailPayload) => recordingReadyEmail(p),
  notice: (p: NoticeEmailPayload) => noticeEmail(p),
};

const MAX_ATTEMPTS = 5;
// Exponential-ish backoff indexed by attempts-so-far, so a transient Resend
// outage retries quickly but a persistently failing address backs off hard.
const BACKOFF_MS = [1, 5, 15, 60, 240].map((m) => m * 60 * 1000);
// A row can be stuck at "pending" forever if the process crashes between
// Resend accepting the request and us persisting that -- there is no other
// path that ever revisits a "pending" row otherwise. Reusing the same row's
// `id` as Resend's idempotencyKey (in attemptSend) is what makes retrying a
// stale-pending row safe: if the original request actually went through,
// Resend returns its original cached response instead of sending again.
const STALE_PENDING_MS = 10 * 60 * 1000;

function client(): Resend | null {
  const key = process.env.RESEND_API_KEY;
  return key ? new Resend(key) : null;
}

async function attemptSend(id: string, toEmail: string, type: EmailType, payload: Record<string, unknown>) {
  const resend = client();
  if (!resend) {
    await markFailed(id, "RESEND_API_KEY is not configured");
    return;
  }
  try {
    const template = TEMPLATES[type](payload);
    const { data, error } = await resend.emails.send(
      {
        from: process.env.RESEND_FROM_EMAIL || "Syntra <onboarding@resend.dev>",
        to: toEmail,
        subject: template.subject,
        html: template.html,
        text: template.text,
        // Calendar invitations travel as a text/calendar attachment so mail
        // clients offer Accept/Decline and calendars update the same event.
        ...(type === "notice" && (payload as NoticeEmailPayload).ics
          ? {
              attachments: [
                {
                  filename: (payload as NoticeEmailPayload).ics!.method === "CANCEL" ? "cancel.ics" : "invite.ics",
                  content: Buffer.from((payload as NoticeEmailPayload).ics!.content, "utf8"),
                  contentType: `text/calendar; charset=utf-8; method=${(payload as NoticeEmailPayload).ics!.method}`,
                },
              ],
            }
          : {}),
      },
      // Belt-and-braces: Resend's own idempotency key, on top of the
      // email_log dedupe claim below, in case the same row is ever retried
      // concurrently with itself.
      { idempotencyKey: id }
    );
    if (error) {
      await markFailed(id, `${error.name}: ${error.message}`);
      console.error("Resend rejected email", type, error);
      return;
    }
    // "sent" means Resend *accepted* the request -- confirming actual inbox
    // delivery would need Resend's delivery webhooks, not wired up here.
    await db
      .update(emailLog)
      .set({ status: "sent", providerMessageId: data?.id, attempts: 1, updatedAt: new Date() })
      .where(eq(emailLog.id, id));
  } catch (e) {
    await markFailed(id, e instanceof Error ? e.message : "unknown error");
    console.error("Sending email threw", type, e);
  }
}

async function markFailed(id: string, message: string) {
  const [row] = await db.select({ attempts: emailLog.attempts }).from(emailLog).where(eq(emailLog.id, id));
  await db
    .update(emailLog)
    .set({ status: "failed", lastError: message.slice(0, 500), attempts: (row?.attempts ?? 0) + 1, updatedAt: new Date() })
    .where(eq(emailLog.id, id));
}

/**
 * Claims `dedupeKey` (an atomic insert, so two concurrent callers -- two
 * overlapping cron runs, a retried webhook -- can only ever have one of them
 * actually send) then attempts delivery. Never throws: a Resend outage must
 * never fail the caller's primary action (a reminder pass, a webhook
 * handler, an invite). Failures are persisted for `retryFailedEmails` to
 * pick up later, with backoff.
 */
export async function sendTransactionalEmail(params: {
  dedupeKey: string;
  toEmail: string;
  type: EmailType;
  payload: Record<string, unknown>;
}): Promise<void> {
  try {
    const claimed = await db
      .insert(emailLog)
      .values({ dedupeKey: params.dedupeKey, toEmail: params.toEmail, type: params.type, payload: params.payload })
      .onConflictDoNothing()
      .returning({ id: emailLog.id });
    if (claimed.length === 0) return; // already claimed (by us or a concurrent caller) -- not sent again
    await attemptSend(claimed[0].id, params.toEmail, params.type, params.payload);
  } catch (e) {
    console.error("sendTransactionalEmail failed before a send was attempted", params.type, e);
  }
}

/**
 * Called from the cron route: retries previously failed sends using their
 * own persisted payload (respecting backoff and MAX_ATTEMPTS), and reclaims
 * any row still stuck at "pending" well past when it should have resolved
 * one way or the other -- a crash between Resend accepting the request and
 * this process recording that is the only way a row ends up stuck like
 * that, and it needs *some* path back to "sent" or "failed", or it would
 * stay pending forever. Needs nothing from the original caller.
 */
export async function retryFailedEmails(limit = 20): Promise<{ attempted: number }> {
  const now = Date.now();
  const candidates = await db
    .select()
    .from(emailLog)
    .where(
      or(
        and(eq(emailLog.status, "failed"), lt(emailLog.attempts, MAX_ATTEMPTS)),
        and(eq(emailLog.status, "pending"), lt(emailLog.updatedAt, new Date(now - STALE_PENDING_MS)))
      )
    )
    .limit(limit * 3);

  let attempted = 0;
  for (const row of candidates) {
    if (attempted >= limit) break;
    if (row.status === "failed") {
      const backoff = BACKOFF_MS[Math.min(row.attempts, BACKOFF_MS.length - 1)];
      if (now - row.updatedAt.getTime() < backoff) continue;
    }
    await attemptSend(row.id, row.toEmail, row.type as EmailType, row.payload);
    attempted++;
  }
  return { attempted };
}
