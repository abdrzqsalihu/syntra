"use server";

import { currentUser } from "@clerk/nextjs/server";
import { eq } from "drizzle-orm";
import { z } from "zod";

import { getGuestIdentity } from "@/actions/guest.actions";
import { upsertUserFromClerk } from "@/lib/clerk-sync";
import { db } from "@/lib/db";
import { messages } from "@/lib/db/schema";

/**
 * In-meeting / post-call chat (Technical Specification: part of continuity,
 * not the deferred persistent-workspace-discussion feature). A plain polled
 * table -- no Stream Chat, no new realtime infrastructure.
 *
 * Works for both a signed-in user and an account-free guest: the actor is
 * resolved from the session that's already established (Clerk, or the
 * guest's own meeting-scoped cookie), never from a client-supplied id.
 */
async function resolveActor(meetingId: string): Promise<{ id: string | null; name: string }> {
  const clerkUser = await currentUser();
  if (clerkUser) {
    await upsertUserFromClerk(db, clerkUser);
    return { id: clerkUser.id, name: clerkUser.username || clerkUser.id };
  }
  const guest = await getGuestIdentity(meetingId);
  if (!guest) throw new Error("No session for this meeting");
  return { id: null, name: guest.name }; // guests have no `users` row to key messages.author_id to
}

const sendMessageInput = z.object({ meetingId: z.string().min(1), body: z.string().trim().min(1).max(2000) });

export async function sendMessage(
  input: unknown
): Promise<{ ok: true } | { ok: false; error: "invalid_input" | "internal_error" }> {
  try {
    const parsed = sendMessageInput.safeParse(input);
    if (!parsed.success) return { ok: false, error: "invalid_input" };
    const { meetingId, body } = parsed.data;

    const actor = await resolveActor(meetingId);
    await db.insert(messages).values({ meetingId, authorId: actor.id, authorName: actor.name, body });
    return { ok: true };
  } catch (e) {
    console.error(e);
    return { ok: false, error: "internal_error" };
  }
}

export async function listMessages(
  meetingId: string
): Promise<{ id: string; authorName: string; body: string; createdAt: Date }[]> {
  return db
    .select({ id: messages.id, authorName: messages.authorName, body: messages.body, createdAt: messages.createdAt })
    .from(messages)
    .where(eq(messages.meetingId, meetingId));
}
