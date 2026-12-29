import "server-only";

import { and, asc, eq, gt, isNotNull, isNull, lt, ne, notExists, or } from "drizzle-orm";

import { createNotificationOnce } from "@/lib/notify";
import { db } from "@/lib/db";
import { meetingParticipants, meetings, users, workspaces, meetingInvitees } from "@/lib/db/schema";
import { shouldSendMeetingEmails } from "@/lib/email/preferences";
import { sendTransactionalEmail } from "@/lib/email/resend";
import type { Database } from "@/lib/db/client";

const REMINDER_LEAD_MS = 15 * 60 * 1000; // 15 minutes before scheduledAt
// A run that lands a little after the start (schedulers drift) still sends
// the reminder -- "starts at 10:00" is useful at 10:03. Past this, it is stale.
const REMINDER_LATE_MS = 10 * 60 * 1000;
const MISSED_GRACE_MS = 30 * 60 * 1000; // wait this long past scheduledAt before calling a no-show "missed"
// Missed-meeting notices only look this far back, so a backlog of old
// meetings can never crowd recent ones out of the batch.
const MISSED_LOOKBACK_MS = 3 * 24 * 60 * 60 * 1000;
const BATCH_SIZE = 50;

/**
 * Who gets notified, and why: workspace *membership* is not the same thing
 * as being an intended attendee, so reminders never fan out to a whole
 * workspace. The creator always counts. Missed-meeting notices go to the
 * creator only; reminders also go to the meeting's invitees
 * (meeting_invitees, see inviteeRecipients).
 */
async function recipientFor(meeting: { createdBy: string }): Promise<string[]> {
  return [meeting.createdBy];
}

/** Current invitees: Syntra accounts get the in-app + email reminder, everyone else email only. */
async function inviteeRecipients(meetingId: string, creatorId: string) {
  const rows = await db
    .select({ userId: meetingInvitees.userId, email: meetingInvitees.email })
    .from(meetingInvitees)
    .where(and(eq(meetingInvitees.meetingId, meetingId), isNull(meetingInvitees.removedAt)));
  return {
    users: [...new Set(rows.map((r) => r.userId).filter((u): u is string => !!u && u !== creatorId))],
    emails: rows.filter((r) => !r.userId).map((r) => r.email),
  };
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

  // Bounded on both sides and filtered to unclaimed rows in SQL. Before,
  // only the upper bound was in SQL: every past meeting that never started
  // matched forever and, once there were enough of them, filled the batch,
  // so upcoming meetings stopped getting reminders at all.
  const due = await db
    .select()
    .from(meetings)
    .where(
      and(
        isNull(meetings.cancelledAt),
        isNull(meetings.startedAt),
        gt(meetings.scheduledAt, new Date(now.getTime() - REMINDER_LATE_MS)),
        lt(meetings.scheduledAt, windowEnd),
        or(isNull(meetings.reminderSentForScheduledAt), ne(meetings.reminderSentForScheduledAt, meetings.scheduledAt))
      )
    )
    .orderBy(asc(meetings.scheduledAt))
    .limit(BATCH_SIZE);

  let processed = 0;
  for (const meeting of due) {
    if (!meeting.scheduledAt) continue;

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

      const invited = await inviteeRecipients(meeting.id, meeting.createdBy);
      for (const userId of [...recipients, ...invited.users]) {
        await createNotificationOnce(userId, "meeting_reminder", payload, `${dedupeKey}:${userId}`);
        if (await shouldSendMeetingEmailsSafely(userId)) {
          await sendEmailFor(userId, "meeting_reminder", payload, `${dedupeKey}:${userId}`);
        }
      }
      for (const email of invited.emails) {
        await sendTransactionalEmail({ dedupeKey: `${dedupeKey}:${email}`, toEmail: email, type: "meeting_reminder", payload });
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
  const lookback = new Date(now.getTime() - MISSED_LOOKBACK_MS);
  // Same reason as the reminder query: claimed rows are excluded in SQL, not
  // in the loop, so they can never fill the batch.
  const unclaimedMissed = or(isNull(meetings.missedNotifiedForScheduledAt), ne(meetings.missedNotifiedForScheduledAt, meetings.scheduledAt));

  const neverStarted = await db
    .select()
    .from(meetings)
    .where(
      and(
        isNull(meetings.cancelledAt),
        isNull(meetings.startedAt),
        lt(meetings.scheduledAt, staleThreshold),
        gt(meetings.scheduledAt, lookback),
        unclaimedMissed
      )
    )
    .orderBy(asc(meetings.scheduledAt))
    .limit(BATCH_SIZE);

  const endedWithoutCreator = await db
    .select()
    .from(meetings)
    .where(
      and(
        isNull(meetings.cancelledAt),
        lt(meetings.scheduledAt, staleThreshold),
        gt(meetings.scheduledAt, lookback),
        unclaimedMissed,
        isNotNull(meetings.endedAt),
        notExists(
          db
            .select()
            .from(meetingParticipants)
            .where(and(eq(meetingParticipants.meetingId, meetings.id), eq(meetingParticipants.userId, meetings.createdBy)))
        )
      )
    )
    .orderBy(asc(meetings.scheduledAt))
    .limit(BATCH_SIZE);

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
