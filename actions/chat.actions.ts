"use server";

import { currentUser } from "@clerk/nextjs/server";
import { and, eq, isNull, sql } from "drizzle-orm";
import { z } from "zod";

import { canUseChat, resolveActor } from "@/lib/chat-access";
import { db } from "@/lib/db";
import { meetingParticipants, meetings, messages, notifications } from "@/lib/db/schema";
import { ensureMeetingCode } from "@/lib/meeting-code";
import { pushToUser } from "@/lib/push";

/**
 * In-meeting / post-call chat (Technical Specification: part of continuity,
 * not the deferred persistent-workspace-discussion feature). Messages live in
 * a plain table; delivery inside the call is instant via Stream call custom
 * events sent by the client, with polling as the fallback -- no second
 * messaging system.
 *
 * Works for both a signed-in user and an account-free guest. Who is asking and
 * whether they may use the chat is decided in lib/chat-access.ts.
 */
const sendMessageInput = z.object({ meetingId: z.string().min(1), body: z.string().trim().min(1).max(2000) });

export async function sendMessage(
  input: unknown
): Promise<{ ok: true; id: string } | { ok: false; error: "invalid_input" | "internal_error" | "not_found" }> {
  try {
    const parsed = sendMessageInput.safeParse(input);
    if (!parsed.success) return { ok: false, error: "invalid_input" };
    const { meetingId, body } = parsed.data;

    const actor = await resolveActor(meetingId);
    if (!(await canUseChat(meetingId, actor))) return { ok: false, error: "not_found" };

    const [row] = await db.insert(messages).values({ meetingId, authorId: actor.id, authorName: actor.name, body }).returning({ id: messages.id });
    // Out-of-meeting notification for the people who aren't watching the chat. Never fails the send.
    await notifyChatRecipients(meetingId, actor, body).catch((e) => console.error("chat notification failed", e));
    return { ok: true, id: row.id };
  } catch (e) {
    console.error(e);
    return { ok: false, error: "internal_error" };
  }
}

export async function listMessages(
  meetingId: string
): Promise<{ id: string; authorId: string | null; authorName: string; body: string; createdAt: Date }[]> {
  const actor = await resolveActor(meetingId).catch(() => null);
  if (!actor || !(await canUseChat(meetingId, actor))) return [];
  return db
    .select({ id: messages.id, authorId: messages.authorId, authorName: messages.authorName, body: messages.body, createdAt: messages.createdAt })
    .from(messages)
    .where(eq(messages.meetingId, meetingId));
}

/**
 * One grouped in-app notification per recipient per meeting: while it's
 * unread, further messages update it ("3 new messages", latest preview)
 * instead of stacking new rows. Recipients are the registered people tied to
 * the meeting -- its creator and anyone who attended -- minus the sender.
 * Read state is cleared when they open the chat (markMeetingChatRead).
 */
async function notifyChatRecipients(meetingId: string, sender: { id: string | null; name: string }, body: string) {
  const [meeting] = await db
    .select({ id: meetings.id, title: meetings.title, createdBy: meetings.createdBy, code: meetings.code, workspaceId: meetings.workspaceId })
    .from(meetings)
    .where(eq(meetings.id, meetingId));
  if (!meeting) return;

  const attendees = await db
    .selectDistinct({ userId: meetingParticipants.userId })
    .from(meetingParticipants)
    .where(eq(meetingParticipants.meetingId, meetingId));
  const recipients = new Set([meeting.createdBy, ...attendees.map((a) => a.userId).filter((v): v is string => !!v)]);
  if (sender.id) recipients.delete(sender.id);
  if (recipients.size === 0) return;

  const code = meeting.code ?? (await ensureMeetingCode(meetingId)) ?? meetingId;
  const preview = body.length > 140 ? `${body.slice(0, 140)}…` : body;

  for (const userId of recipients) {
    const [existing] = await db
      .select({ id: notifications.id, payload: notifications.payload })
      .from(notifications)
      .where(
        and(
          eq(notifications.userId, userId),
          eq(notifications.type, "new_message"),
          isNull(notifications.readAt),
          sql`${notifications.payload}->>'meetingId' = ${meetingId}`
        )
      );
    const count = existing ? Number((existing.payload as { count?: number }).count ?? 1) + 1 : 1;
    const payload = { meetingId, meetingTitle: meeting.title, code, workspaceId: meeting.workspaceId, senderName: sender.name, preview, count };
    if (existing) {
      await db.update(notifications).set({ payload, createdAt: new Date() }).where(eq(notifications.id, existing.id));
    } else {
      const [row] = await db.insert(notifications).values({ userId, type: "new_message", payload }).returning({ id: notifications.id });
      // Push once per unread group (the first message); later ones update the tray row silently.
      await pushToUser(userId, { id: row?.id, type: "new_message", payload });
    }
  }
}

/** Opening a meeting's chat clears its grouped message notification for this user (all tabs and devices). */
export async function markMeetingChatRead(meetingId: string): Promise<void> {
  const u = await currentUser();
  if (!u) return; // guests have no notification inbox
  await db
    .update(notifications)
    .set({ readAt: new Date() })
    .where(
      and(
        eq(notifications.userId, u.id),
        eq(notifications.type, "new_message"),
        isNull(notifications.readAt),
        sql`${notifications.payload}->>'meetingId' = ${meetingId}`
      )
    );
}
