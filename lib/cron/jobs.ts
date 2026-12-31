import "server-only";
import { and, eq, isNull, lt, or, sql } from "drizzle-orm";

import { runLifecycleSweep } from "@/lib/account-lifecycle";
import { handleBachsEvent } from "@/lib/billing/bachs-events";
import { closeEndedPrepaid, reconcileSubscriptions, remindPrepaidEnding } from "@/lib/billing/reconcile";
import { handleClerkEvent } from "@/lib/clerk-events";
import { db } from "@/lib/db";
import { scheduledJobs } from "@/lib/db/schema";
import { retryFailedEmails } from "@/lib/email/resend";
import { endOverdueMeetings } from "@/lib/meeting-limits";
import { reportError } from "@/lib/monitoring";
import { sweepDeadPushSubscriptions } from "@/lib/push";
import { sweepRateLimits } from "@/lib/rate-limit";
import { checkOpenTakes } from "@/lib/recordings";
import { notifyTrialsEnding, runRecordingRetention } from "@/lib/retention";
import { processDueMeetingReminders, processMissedMeetings } from "@/lib/scheduled-notifications";
import { handleStreamEvent, notifyRecordingReady } from "@/lib/stream-events";
import { retryFailedWebhooks } from "@/lib/webhook-inbox";

/**
 * Scheduled work, in three groups by how soon it matters. An external
 * scheduler (cron-job.org; Vercel Hobby only allows daily crons) calls
 * /api/cron/<group> with Authorization: Bearer CRON_SECRET.
 *
 *   frequent  every 15 min reminders (15 min before, sent up to 10 min late, so
 *                          every meeting meets at least one run), missed
 *                          meetings, calls and recordings past their limits,
 *                          email and webhook retries
 *   hourly    every hour   trial-ending notices, billing reconciliation and
 *                          prepaid reminders/expiry, rate-limit sweep
 *   daily     once a day   recording retention, workspace/account purge and
 *                          table trimming, dead push subscriptions
 *
 * Safety:
 *  - every processor claims its own work against the data (a meeting's
 *    time, a dedupe key, a conditional update), so a late, missed, repeated
 *    or overlapping run never duplicates anything, and the next run picks up
 *    whatever a missed one left;
 *  - a lease row per group (scheduled_jobs) means only one run of a group
 *    executes at a time; it expires by itself if a run is killed;
 *  - a time budget below cron-job.org's 30 s timeout: once it's spent, the
 *    remaining steps are deferred to the next run (reported as "deferred").
 */

export { cronAuthorized } from "./auth";

export type JobGroup = "frequent" | "hourly" | "daily";
type Step = [name: string, run: () => Promise<unknown>];

const webhookHandlers = { stream: handleStreamEvent, clerk: handleClerkEvent, bachs: handleBachsEvent };

const GROUPS: Record<JobGroup, Step[]> = {
  frequent: [
    ["reminders", processDueMeetingReminders],
    ["missed", processMissedMeetings],
    ["meetingLimits", endOverdueMeetings],
    ["recordings", () => checkOpenTakes(notifyRecordingReady)],
    ["emailRetries", retryFailedEmails],
    ["webhookRetries", () => retryFailedWebhooks(webhookHandlers)],
  ],
  hourly: [
    ["trialsEnding", notifyTrialsEnding],
    ["billingReconcile", () => reconcileSubscriptions()],
    ["prepaidReminders", () => remindPrepaidEnding()],
    ["prepaidExpiry", () => closeEndedPrepaid()],
    ["rateLimitSweep", sweepRateLimits],
  ],
  daily: [
    ["retention", runRecordingRetention],
    ["lifecycle", runLifecycleSweep],
    ["pushSweep", sweepDeadPushSubscriptions],
  ],
};

export const JOB_GROUPS = Object.keys(GROUPS) as JobGroup[];
export const isJobGroup = (v: string): v is JobGroup => v in GROUPS;

const LEASE_MS = 120_000;
const BUDGET_MS = 24_000;

async function acquire(job: JobGroup): Promise<boolean> {
  await db.insert(scheduledJobs).values({ job }).onConflictDoNothing();
  const now = new Date();
  const rows = await db
    .update(scheduledJobs)
    .set({ lockedUntil: new Date(now.getTime() + LEASE_MS), lastStartedAt: now, runs: sql`${scheduledJobs.runs} + 1` })
    .where(and(eq(scheduledJobs.job, job), or(isNull(scheduledJobs.lockedUntil), lt(scheduledJobs.lockedUntil, now))))
    .returning({ job: scheduledJobs.job });
  return rows.length > 0;
}

export type GroupRun = {
  job: JobGroup;
  ok: boolean;
  skipped?: "already_running";
  ms: number;
  results: Record<string, unknown>;
  errors: string[];
  deferred: string[];
};

export async function runGroup(job: JobGroup, budgetMs = BUDGET_MS): Promise<GroupRun> {
  const started = Date.now();
  if (!(await acquire(job))) return { job, ok: true, skipped: "already_running", ms: Date.now() - started, results: {}, errors: [], deferred: [] };

  const results: Record<string, unknown> = {};
  const errors: string[] = [];
  const deferred: string[] = [];
  for (const [name, step] of GROUPS[job]) {
    if (Date.now() - started > budgetMs) {
      deferred.push(name);
      continue;
    }
    try {
      results[name] = await step();
    } catch (e) {
      errors.push(name);
      await reportError(e, { source: "server", routePath: `/api/cron/${job}`, extra: { step: name } });
    }
  }
  const run: GroupRun = { job, ok: errors.length === 0, ms: Date.now() - started, results, errors, deferred };
  try {
    await db
      .update(scheduledJobs)
      .set({
        lockedUntil: null,
        lastFinishedAt: new Date(),
        lastOk: run.ok ? 1 : 0,
        lastResult: { ms: run.ms, results, deferred },
        lastError: errors.length ? errors.join(", ") : null,
      })
      .where(eq(scheduledJobs.job, job));
  } catch (e) {
    await reportError(e, { source: "server", routePath: `/api/cron/${job}`, extra: { step: "release" } });
  }
  console.log(JSON.stringify({ level: run.ok ? "info" : "error", at: new Date().toISOString(), cron: job, ms: run.ms, errors, deferred }));
  return run;
}

/** Last run of each group, for the admin health page. */
export async function jobHealth() {
  return db.select().from(scheduledJobs);
}
