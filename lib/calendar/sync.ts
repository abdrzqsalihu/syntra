import "server-only";
import { and, eq, isNull } from "drizzle-orm";

import { userPlan } from "@/lib/billing/entitlements";
import { PLANS } from "@/lib/billing/plans";
import { db } from "@/lib/db";
import { calendarEvents, meetingInvitees, meetings, users, type Meeting } from "@/lib/db/schema";
import { sendTransactionalEmail } from "@/lib/email/resend";
import { buildIcs } from "@/lib/ics";
import { createNotificationOnce } from "@/lib/notify";
import { siteUrl } from "@/lib/site";

import { activeConnection, withToken } from "./connections";
import { cancelEvent, createEvent, updateEvent, type ProviderEvent } from "./providers";

/**
 * Keeps invitees informed about a scheduled meeting, exactly once per change.
 *
 * - Organiser on Pro/Team/trial with a calendar connected: the event lives in
 *   their Google/Outlook calendar and the provider emails the invitations,
 *   updates and cancellations (one calendar_events row per meeting, so no
 *   duplicates on retry).
 * - Otherwise (no calendar, Free plan, or the provider call fails): Syntra
 *   emails each invitee with an .ics attachment (stable UID + SEQUENCE).
 * - Invitees with a Syntra account also get an in-app (and push) notice.
 *
 * Every send is deduplicated on (meeting, sequence, recipient), so calling
 * this twice for the same change sends nothing new.
 */

export type SyncKind = "invite" | "update" | "cancel";

const joinUrl = (m: Meeting) => new URL(`/meeting/${m.code ?? m.id}`, siteUrl()).toString();

function whenText(d: Date) {
  return d.toLocaleString("en-GB", { weekday: "long", day: "numeric", month: "long", hour: "2-digit", minute: "2-digit", timeZone: "UTC", timeZoneName: "short" });
}

export async function syncMeetingInvitations(meetingId: string, kind: SyncKind, opts: { onlyEmails?: string[] } = {}): Promise<{ via: "calendar" | "email" | "none" }> {
  const [m] = await db.select().from(meetings).where(eq(meetings.id, meetingId));
  if (!m || !m.scheduledAt) return { via: "none" };
  const [organizer] = await db.select().from(users).where(eq(users.id, m.createdBy));
  if (!organizer) return { via: "none" };

  const invitees = await db
    .select()
    .from(meetingInvitees)
    .where(and(eq(meetingInvitees.meetingId, meetingId), kind === "cancel" ? undefined : isNull(meetingInvitees.removedAt)));
  const recipients = opts.onlyEmails ? invitees.filter((i) => opts.onlyEmails!.includes(i.email)) : invitees;
  const startsAt = m.scheduledAt;
  const url = joinUrl(m);
  const end = new Date(m.scheduledAt.getTime() + m.durationMinutes * 60_000);

  // 1. Provider calendar.
  let via: "calendar" | "email" | "none" = "none";
  const plan = await userPlan(m.createdBy);
  const conn = PLANS[plan.plan === "trial" ? "pro" : plan.plan].limits.calendarIntegration ? await activeConnection(m.createdBy) : null;
  if (conn) {
    try {
      const event: ProviderEvent = {
        meetingId,
        title: m.title,
        description: "",
        url,
        start: m.scheduledAt,
        end,
        attendees: invitees.filter((i) => !i.removedAt).map((i) => ({ email: i.email, name: i.name })),
      };
      const [existing] = await db.select().from(calendarEvents).where(and(eq(calendarEvents.meetingId, meetingId), eq(calendarEvents.connectionId, conn.id)));
      // Removing some invitees is an update of the event (the provider notifies the removed ones), not a cancellation.
      const partialCancel = kind === "cancel" && !!opts.onlyEmails;
      await withToken(conn, async (token) => {
        if (kind === "cancel" && !partialCancel) {
          if (existing) await cancelEvent(conn.provider, token, existing.providerEventId);
        } else if (existing) {
          await updateEvent(conn.provider, token, existing.providerEventId, event);
        } else {
          const id = await createEvent(conn.provider, token, event);
          await db.insert(calendarEvents).values({ meetingId, connectionId: conn.id, providerEventId: id }).onConflictDoNothing();
        }
      });
      if (existing || kind !== "cancel" || partialCancel) via = "calendar";
    } catch (e) {
      console.error("calendar sync failed; falling back to email", meetingId, e);
    }
  }

  // 2. Email + .ics when the calendar didn't carry it.
  if (via !== "calendar" && recipients.length) {
    via = "email";
    const ics = buildIcs({
      meetingId,
      sequence: m.calendarSequence,
      title: m.title,
      url,
      start: m.scheduledAt,
      durationMinutes: m.durationMinutes,
      organizer: { name: organizer.name, email: organizer.email },
      attendees: invitees.filter((i) => !i.removedAt || kind === "cancel").map((i) => ({ email: i.email, name: i.name })),
      method: kind === "cancel" ? "CANCEL" : "REQUEST",
    });
    const heading =
      kind === "invite" ? `${organizer.name} invited you to ${m.title}` : kind === "update" ? `${m.title} has a new time` : `${m.title} was cancelled`;
    await Promise.all(
      recipients.map((r) =>
        sendTransactionalEmail({
          dedupeKey: `invite:${meetingId}:${m.calendarSequence}:${kind}:${r.email}`,
          toEmail: r.email,
          type: "notice",
          payload: {
            subject: heading,
            heading,
            paragraphs:
              kind === "cancel"
                ? [`The meeting planned for ${whenText(startsAt)} won't take place.`]
                : [`${whenText(startsAt)}, ${m.durationMinutes} minutes.`, "The attached invitation adds it to your calendar."],
            ...(kind === "cancel" ? {} : { ctaLabel: "Open meeting", ctaUrl: url }),
            footer: `You're receiving this because ${organizer.name} added you to a Syntra meeting.`,
            ics: { content: ics, method: kind === "cancel" ? "CANCEL" : "REQUEST" },
          },
        })
      )
    );
  }

  // 3. In-app for invitees who have accounts.
  const type = kind === "invite" ? "meeting_invitation" : kind === "update" ? "meeting_updated" : "meeting_cancelled";
  await Promise.all(
    recipients
      .filter((r) => r.userId && r.userId !== m.createdBy)
      .map((r) =>
        createNotificationOnce(
          r.userId!,
          type,
          { meetingId, meetingTitle: m.title, scheduledAt: m.scheduledAt!.toISOString(), inviterName: organizer.name, code: m.code },
          `${type}:${meetingId}:${m.calendarSequence}:${r.userId}`
        )
      )
  );
  return { via };
}
