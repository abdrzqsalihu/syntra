import "server-only";
import { NextRequest, NextResponse } from "next/server";

import { retryFailedEmails } from "@/lib/email/resend";
import { processDueMeetingReminders, processMissedMeetings } from "@/lib/scheduled-notifications";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * The one scheduled entry point for everything that needs "run periodically,
 * not on a user request": meeting reminders, missed-meeting detection, and
 * retrying emails that failed on their first attempt.
 *
 * Triggered by two independent schedulers, both pointed at this same
 * endpoint (see README notes in the completion report): Vercel's own daily
 * cron (vercel.json) as a guaranteed-to-exist fallback, and (recommended) a
 * GitHub Actions workflow on a 5-minute schedule for real reminder
 * timeliness. Both authenticate with the same bearer secret. Because every
 * processor claims its own work with a conditional UPDATE keyed to the data
 * it's acting on (not a timestamp of "last run"), it's safe to call this
 * from both schedulers, call it more than once in the same window, or have
 * a run be late, skipped, or overlap with the next one.
 */
async function handle(req: NextRequest) {
  const expected = process.env.CRON_SECRET;
  const auth = req.headers.get("authorization");
  if (!expected || auth !== `Bearer ${expected}`) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }

  const results = {
    reminders: { processed: 0 },
    missed: { processed: 0 },
    emailRetries: { attempted: 0 },
    errors: [] as string[],
  };

  try {
    results.reminders = await processDueMeetingReminders();
  } catch (e) {
    console.error("processDueMeetingReminders failed", e);
    results.errors.push("reminders");
  }

  try {
    results.missed = await processMissedMeetings();
  } catch (e) {
    console.error("processMissedMeetings failed", e);
    results.errors.push("missed");
  }

  try {
    results.emailRetries = await retryFailedEmails();
  } catch (e) {
    console.error("retryFailedEmails failed", e);
    results.errors.push("emailRetries");
  }

  return NextResponse.json({ ok: results.errors.length === 0, ...results });
}

export const GET = handle;
export const POST = handle;
