"use server";

import { currentUser } from "@clerk/nextjs/server";
import { and, eq, isNull, sql } from "drizzle-orm";
import { z } from "zod";

import { getGuestIdentity } from "@/actions/guest.actions";
import { upsertUserFromClerk } from "@/lib/clerk-sync";
import { displayNameOf } from "@/lib/display-name";
import { db } from "@/lib/db";
import { meetingParticipants, meetings, messages, notifications } from "@/lib/db/schema";
import { requireMeetingContext } from "@/lib/meeting-continuity-access";
import { ensureMeetingCode } from "@/lib/meeting-code";
import { streamClient } from "@/lib/meetingAccess";
import { pushToUser } from "@/lib/push";

/**
 * In-meeting / post-call chat (Technical Specification: part of continuity,
 * not the deferred persistent-workspace-discussion feature). Messages live in
 * a plain table; delivery inside the call is instant via Stream call custom
 * events sent by the client, with polling as the fallback -- no second
 * messaging system.
 *
 * Works for both a signed-in user and an account-free guest: the actor is
 * resolved from the session that's already established (Clerk, or the
 * guest's own meeting-scoped cookie), never from a client-supplied id.
 */
async function resolveActor(meetingId: string): Promise<{ id: string | null; streamId: string; name: string; kind: "user" | "guest" }> {
  const clerkUser = await currentUser();
  if (clerkUser) {
    await upsertUserFromClerk(db, clerkUser);
    return { id: clerkUser.id, streamId: clerkUser.id, name: displayNameOf(clerkUser), kind: "user" };
  }
  const guest = await getGuestIdentity(meetingId);
  if (!guest) throw new Error("No session for this meeting");
  return { id: null, streamId: guest.id, name: guest.name, kind: "guest" }; // guests have no users row to key messages.author_id to
}

/**
 * Who may read and write a meeting's chat: workspace members (or a personal
 * meeting's creator), or anyone the host admitted to the call -- members and
 * guests alike. Checked on every read and write.
 */
async function canUseChat(meetingId: string, actor: { id: string | null; streamId: string; kind: "user" | "guest" }) {
  if (actor.kind === "user" && actor.id) {
    const ok = await requireMeetingContext(db, meetingId, actor.id).then(
      () => true,
      () => false
    );
    if (ok) return true;
  }
  try {
    const res = await streamClient().video.call("default", meetingId).get({ members_limit: 100 });
    if (res.call.created_by?.id === actor.streamId) return true;
    const me = res.members.find((m) => m.user_id === actor.streamId);
    return !!me && me.role !== "pending";
  } catch {
    return false;
  }
}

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
