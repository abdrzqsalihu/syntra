import "server-only";
import { and, asc, eq, isNull, lte, sql } from "drizzle-orm";

import { retentionDaysFor, type BillingOwner } from "@/lib/billing/entitlements";
import { effectiveRetentionDays, GRACE, PLANS } from "@/lib/billing/plans";
import { trialsEndingSoon } from "@/lib/billing/trial";
import { db } from "@/lib/db";
import { meetings, recordings } from "@/lib/db/schema";
import { sendTransactionalEmail } from "@/lib/email/resend";
import { createNotificationOnce } from "@/lib/notify";
import { deleteRecordingFiles } from "@/lib/recording-files";
import { siteUrl } from "@/lib/site";

const DAY = 24 * 60 * 60 * 1000;

/**
 * Recording retention, per the plan of whoever the meeting belongs to
 * (lib/billing/plans.ts recordingRetentionDays, with the post-downgrade
 * grace). The meeting's creator is warned GRACE.recordingExpiryWarningDays
 * before deletion, once. The days count from the end of the recording. Only
 * finished recordings are considered, never one still running or processing.
 * One whose deletion failed goes to the back of the queue. Note Stream's own storage keeps files for two weeks
 * unless external storage is configured (docs/launch.md); this job governs
 * Syntra's record and any longer-lived files.
 */
export async function runRecordingRetention(limit = 100): Promise<{ deleted: number; warned: number }> {
  const endedAt = sql<Date>`COALESCE(${recordings.endedAt}, ${recordings.readyAt}, ${recordings.createdAt})`.mapWith(recordings.createdAt);
  // Nothing on any plan needs attention before this, so newer rows can't crowd the batch.
  const soonest = Math.min(...Object.values(PLANS).map((p) => effectiveRetentionDays(p.limits.recordingRetentionDays))) - GRACE.recordingExpiryWarningDays;
  const rows = await db
    .select({ id: recordings.id, meetingId: recordings.meetingId, endedAt, workspaceId: meetings.workspaceId, createdBy: meetings.createdBy, title: meetings.title })
    .from(recordings)
    .innerJoin(meetings, eq(meetings.id, recordings.meetingId))
    .where(and(isNull(recordings.deletedAt), eq(recordings.status, "ready"), lte(endedAt, new Date(Date.now() - soonest * DAY).toISOString())))
    .orderBy(asc(sql`COALESCE(${recordings.deleteAttemptedAt}, ${endedAt})`))
    .limit(limit);

  const cache = new Map<string, number>();
  let deleted = 0;
  let warned = 0;
  for (const r of rows) {
    const owner: BillingOwner = r.workspaceId ? { type: "workspace", id: r.workspaceId } : { type: "user", id: r.createdBy };
    const key = `${owner.type}:${owner.id}`;
    if (!cache.has(key)) cache.set(key, await retentionDaysFor(owner));
    const expiresAt = r.endedAt.getTime() + cache.get(key)! * DAY;
    try {
      if (expiresAt <= Date.now()) {
        await deleteRecordingFiles(r.meetingId, [r.id]);
        deleted++;
      } else if (expiresAt - GRACE.recordingExpiryWarningDays * DAY <= Date.now()) {
        await createNotificationOnce(
          r.createdBy,
          "recording_expiring",
          { meetingId: r.meetingId, meetingTitle: r.title, expiresAt: new Date(expiresAt).toISOString() },
          `recording_expiring:${r.id}`
        );
        warned++;
      }
    } catch (e) {
      console.error("retention failed for recording", r.id, e);
    }
  }
  return { deleted, warned };
}

/** "Your trial ends soon" once per trial, in-app and by email. */
export async function notifyTrialsEnding(): Promise<{ notified: number }> {
  const rows = await trialsEndingSoon();
  let notified = 0;
  for (const u of rows) {
    if (!u.trialEndsAt) continue;
    const key = `trial_ending:${u.id}:${u.trialEndsAt.toISOString()}`;
    await createNotificationOnce(u.id, "trial_ending", { trialEndsAt: u.trialEndsAt.toISOString() }, key);
    await sendTransactionalEmail({
      dedupeKey: key,
      toEmail: u.email,
      type: "notice",
      payload: {
        subject: "Your Syntra trial ends soon",
        heading: "Your trial ends soon",
        paragraphs: [
          `Your trial ends on ${u.trialEndsAt.toLocaleDateString("en-GB", { day: "numeric", month: "long", timeZone: "UTC" })}. After that your account moves to Free on its own: nothing is charged and nothing is deleted.`,
          "To keep longer recordings, calendar sync, export and bigger meetings, choose Pro or Team.",
        ],
        ctaLabel: "See plans",
        ctaUrl: new URL("/settings/billing", siteUrl()).toString(),
      },
    });
    notified++;
  }
  return { notified };
}
