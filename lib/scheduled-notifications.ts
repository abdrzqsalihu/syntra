import "server-only";

import { and, eq, isNull, lt, notExists, or } from "drizzle-orm";

import { createNotificationOnce } from "@/lib/notify";
import { db } from "@/lib/db";
import { meetingParticipants, meetings, users, workspaces } from "@/lib/db/schema";
import { shouldSendMeetingEmails } from "@/lib/email/preferences";
import { sendTransactionalEmail } from "@/lib/email/resend";
import type { Database } from "@/lib/db/client";

const REMINDER_LEAD_MS = 15 * 60 * 1000; // 15 minutes before scheduledAt
const MISSED_GRACE_MS = 30 * 60 * 1000; // wait this long past scheduledAt before calling a no-show "missed"
const BATCH_SIZE = 50;

/**
 * Who gets notified, and why: Syntra has no explicit "who's invited to this
 * meeting" model (a scheduled meeting is just a row with a creator and an
 * optional workspace) -- workspace *membership* is not the same thing as
 * being an intended attendee, so fanning a reminder or a missed-meeting
 * notice out to every workspace member would be inventing a relationship
 * that doesn't exist in the data. The one relationship Syntra can always
 * stand behind is the meeting's creator -- they scheduled it, so they are
 * definitely an intended participant. If a reliable invited-attendee list
 * is ever added to the schema, this is the one place recipient logic needs
 * to change.
 */
async function recipientFor(meeting: { createdBy: string }): Promise<string[]> {
  return [meeting.createdBy];
}

/** The short join link (/meeting/abc-defg-hij); falls back to the id for meetings that predate codes (it still resolves). */
function meetingUrl(meeting: { id: string; code: string | null }): string {
  return `${process.env.NEXT_PUBLIC_BASE_URL}/meeting/${meeting.code ?? meeting.id}`;
}

async function workspaceName(tx: Database, workspaceId: string | null): Promise<string | null> {
  if (!workspaceId) return null;
  const [row] = await tx.select({ name: workspaces.name }).from(workspaces).where(eq(workspaces.id, workspaceId));
  return row?.name ?? null;
}

/**
 * Finds meetings starting within REMINDER_LEAD_MS and sends one reminder
 * each. Claims each row with a conditional UPDATE (reminderSentForScheduledAt
 * := scheduledAt, only WHERE it wasn't already set to that exact value) --
 * so two overlapping cron runs, or the daily Vercel cron and the GitHub
 * Actions ping landing in the same window, can't both send it. Because the
 * claim is keyed to the *current* scheduledAt rather than a boolean, a
 * reschedule automatically makes the meeting eligible for a new reminder
 * with no extra wiring. Being late (a delayed or skipped execution) just
 * means the 15-minute window may have narrowed or closed by the time this
 * runs -- it degrades to "reminder sent late or not at all", never a crash
 * or a duplicate.
 */
export async function processDueMeetingReminders(): Promise<{ processed: number }> {
  const now = new Date();
  const windowEnd = new Date(now.getTime() + REMINDER_LEAD_MS);

  const due = await db
    .select()
    .from(meetings)
    .where(
      and(
        isNull(meetings.cancelledAt),
        isNull(meetings.startedAt),
        lt(meetings.scheduledAt, windowEnd)
        // scheduledAt > now is checked per-row below (drizzle lacks a clean
        // "column > now()" without a raw sql fragment per column pairing;
        // doing the final filter in JS keeps this readable).
      )
    )
    .limit(BATCH_SIZE * 4);

  let processed = 0;
  for (const meeting of due) {
    if (!meeting.scheduledAt || meeting.scheduledAt.getTime() <= now.getTime()) continue; // already started its window; not "upcoming" anymore
    if (meeting.reminderSentForScheduledAt?.getTime() === meeting.scheduledAt.getTime()) continue;
    if (processed >= BATCH_SIZE) break;

    // One meeting's failure (a DB hiccup, an unexpected throw) must never
    // abort the rest of the batch -- every other due meeting still gets its
    // reminder this run.
    try {
      const recipients = await recipientFor(meeting);
      const wsName = await workspaceName(db, meeting.workspaceId);
      const payload = {
        meetingTitle: meeting.title,
        scheduledAt: meeting.scheduledAt.toISOString(),
        workspaceName: wsName,
        meetingUrl: meetingUrl(meeting),
        meetingId: meeting.id,
      };
      const dedupeKey = `reminder:${meeting.id}:${meeting.scheduledAt.toISOString()}`;

      for (const userId of recipients) {
        await createNotificationOnce(userId, "meeting_reminder", payload, `${dedupeKey}:${userId}`);
        if (await shouldSendMeetingEmailsSafely(userId)) {
          await sendEmailFor(userId, "meeting_reminder", payload, `${dedupeKey}:${userId}`);
        }
      }

      // Claimed *after* notifying, not before: createNotificationOnce and
      // sendTransactionalEmail are each idempotent on their own dedupeKey,
      // so a concurrent duplicate attempt here is merely redundant work, not
      // a double-send. But if this claim happened *first* and notifying then
      // threw, this meeting would be marked handled despite nobody actually
      // being told -- permanently, since nothing ever revisits an
      // already-claimed row. Claiming last means a failure here just leaves
      // the meeting unclaimed, so the next run retries it (safely, thanks to
      // the same idempotency). isNull(cancelledAt) is re-checked here too,
      // since the meeting could have been cancelled in the moments between
      // the select above and this point.
      await db
        .update(meetings)
        .set({ reminderSentForScheduledAt: meeting.scheduledAt })
        .where(
          and(
            eq(meetings.id, meeting.id),
            eq(meetings.scheduledAt, meeting.scheduledAt),
            isNull(meetings.cancelledAt),
            or(isNull(meetings.reminderSentForScheduledAt), lt(meetings.reminderSentForScheduledAt, meeting.scheduledAt))
          )
        );
      processed++;
    } catch (e) {
      console.error("processDueMeetingReminders failed for meeting", meeting.id, e);
    }
  }

  return { processed };
}

/**
 * Two distinct "missed" conditions, both scoped to the creator only (see
 * recipientFor above):
 *  - never started at all, well past its scheduled time (a true no-show,
 *    not a webhook that's merely running a bit late -- MISSED_GRACE_MS is
 *    the buffer against that).
 *  - it *did* happen (endedAt is set, from Stream's call.ended webhook) but
 *    the creator's own meeting_participants row never got a join -- real
 *    attendance data, not an assumption.
 * Both are claimed the same way as reminders, keyed to scheduledAt, so a
 * reschedule or a delayed cron run behaves the same way.
 */
export async function processMissedMeetings(): Promise<{ processed: number }> {
  const now = new Date();
  const staleThreshold = new Date(now.getTime() - MISSED_GRACE_MS);

  const neverStarted = await db
    .select()
    .from(meetings)
    .where(
      and(isNull(meetings.cancelledAt), isNull(meetings.startedAt), lt(meetings.scheduledAt, staleThreshold))
    )
    .limit(BATCH_SIZE * 2);

  const endedWithoutCreator = await db
    .select()
    .from(meetings)
    .where(
      and(
        isNull(meetings.cancelledAt),
        lt(meetings.scheduledAt, staleThreshold),
        notExists(
          db
            .select()
            .from(meetingParticipants)
            .where(and(eq(meetingParticipants.meetingId, meetings.id), eq(meetingParticipants.userId, meetings.createdBy)))
        )
      )
    )
    .limit(BATCH_SIZE * 2);

  const candidates = [...neverStarted, ...endedWithoutCreator.filter((m) => m.endedAt)];
  const seen = new Set<string>();
  let processed = 0;

  for (const meeting of candidates) {
    if (seen.has(meeting.id)) continue;
    seen.add(meeting.id);
    if (!meeting.scheduledAt) continue;
    if (meeting.missedNotifiedForScheduledAt?.getTime() === meeting.scheduledAt.getTime()) continue;
    if (processed >= BATCH_SIZE) break;

    try {
      const recipients = await recipientFor(meeting);
      const wsName = await workspaceName(db, meeting.workspaceId);
      const payload = {
        meetingTitle: meeting.title,
        scheduledAt: meeting.scheduledAt.toISOString(),
        workspaceName: wsName,
        meetingUrl: meetingUrl(meeting),
        meetingId: meeting.id,
      };
      const dedupeKey = `missed:${meeting.id}:${meeting.scheduledAt.toISOString()}`;

      for (const userId of recipients) {
        await createNotificationOnce(userId, "meeting_missed", payload, `${dedupeKey}:${userId}`);
        if (await shouldSendMeetingEmailsSafely(userId)) {
          await sendEmailFor(userId, "meeting_missed", payload, `${dedupeKey}:${userId}`);
        }
      }

      // See the matching comment in processDueMeetingReminders: claimed
      // last, not first, and re-checks isNull(cancelledAt) for the same
      // reason.
      await db
        .update(meetings)
        .set({ missedNotifiedForScheduledAt: meeting.scheduledAt })
        .where(
          and(
            eq(meetings.id, meeting.id),
            eq(meetings.scheduledAt, meeting.scheduledAt),
            isNull(meetings.cancelledAt),
            or(isNull(meetings.missedNotifiedForScheduledAt), lt(meetings.missedNotifiedForScheduledAt, meeting.scheduledAt))
          )
        );
      processed++;
    } catch (e) {
      console.error("processMissedMeetings failed for meeting", meeting.id, e);
    }
  }

  return { processed };
}

async function shouldSendMeetingEmailsSafely(userId: string): Promise<boolean> {
  try {
    return await shouldSendMeetingEmails(userId);
  } catch {
    return false; // a preference lookup failure should never crash the batch, and defaults closed
  }
}

async function sendEmailFor(
  userId: string,
  type: "meeting_reminder" | "meeting_missed",
  payload: Record<string, unknown>,
  dedupeKey: string
) {
  const [user] = await db.select({ email: users.email }).from(users).where(eq(users.id, userId));
  if (!user?.email) return;
  await sendTransactionalEmail({ dedupeKey, toEmail: user.email, type, payload });
}
