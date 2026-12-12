"use server";

import { currentUser } from "@clerk/nextjs/server";
import { and, eq } from "drizzle-orm";
import { z } from "zod";

import { createNotificationsForOtherMembers } from "@/actions/notifications.actions";
import { upsertUserFromClerk } from "@/lib/clerk-sync";
import { db } from "@/lib/db";
import { notes, users } from "@/lib/db/schema";
import { canManageOthers, MeetingAccessError, requireMeetingContext } from "@/lib/meeting-continuity-access";

export type ActionResult<T> = { ok: true; data: T } | { ok: false; error: "invalid_input" | "not_found" | "internal_error" };

function err(error: "invalid_input" | "not_found" | "internal_error"): { ok: false; error: typeof error } {
  return { ok: false, error };
}

function fromCaught(e: unknown) {
  if (e instanceof MeetingAccessError) return err("not_found");
  console.error(e);
  return err("internal_error");
}

async function requireUser() {
  const u = await currentUser();
  if (!u) throw new Error("You need to be signed in");
  await upsertUserFromClerk(db, u);
  return u;
}

const createNoteInput = z.object({
  meetingId: z.string().min(1),
  body: z.string().trim().min(1).max(5000),
  type: z.enum(["note", "decision"]).default("note"),
});

export async function createNote(input: unknown): Promise<ActionResult<{ id: string }>> {
  try {
    const user = await requireUser();
    const parsed = createNoteInput.safeParse(input);
    if (!parsed.success) return err("invalid_input");
    const { meetingId, body, type } = parsed.data;

    const { meeting } = await requireMeetingContext(db, meetingId, user.id);

    const [row] = await db
      .insert(notes)
      .values({ meetingId, workspaceId: meeting.workspaceId, authorId: user.id, body, type })
      .returning({ id: notes.id });

    if (meeting.workspaceId) {
      await createNotificationsForOtherMembers(meeting.workspaceId, user.id, type === "decision" ? "new_decision" : "new_note", {
        meetingId,
        meetingTitle: meeting.title,
        workspaceId: meeting.workspaceId,
      });
    }

    return { ok: true, data: { id: row.id } };
  } catch (e) {
    return fromCaught(e);
  }
}

const updateNoteInput = z.object({ noteId: z.string().min(1), body: z.string().trim().min(1).max(5000) });

export async function updateNote(input: unknown): Promise<ActionResult<{ id: string }>> {
  try {
    const user = await requireUser();
    const parsed = updateNoteInput.safeParse(input);
    if (!parsed.success) return err("invalid_input");
    const { noteId, body } = parsed.data;

    const [note] = await db.select().from(notes).where(eq(notes.id, noteId));
    if (!note) return err("not_found");

    const { role } = await requireMeetingContext(db, note.meetingId, user.id);
    if (note.authorId !== user.id && !canManageOthers(role)) return err("not_found");

    await db.update(notes).set({ body, updatedAt: new Date() }).where(eq(notes.id, noteId));
    return { ok: true, data: { id: noteId } };
  } catch (e) {
    return fromCaught(e);
  }
}

export async function deleteNote(noteId: string): Promise<ActionResult<{ id: string }>> {
  try {
    const user = await requireUser();
    const [note] = await db.select().from(notes).where(eq(notes.id, noteId));
    if (!note) return err("not_found");

    // Same bar as editing: the author, or a workspace owner/admin (or the
    // creator of a personal meeting) acting on someone else's note.
    const { role } = await requireMeetingContext(db, note.meetingId, user.id);
    if (note.authorId !== user.id && !canManageOthers(role)) return err("not_found");

    await db.delete(notes).where(eq(notes.id, noteId));
    return { ok: true, data: { id: noteId } };
  } catch (e) {
    return fromCaught(e);
  }
}

export async function listMeetingNotes(
  meetingId: string
): Promise<ActionResult<{ id: string; type: "note" | "decision"; body: string; authorName: string; authorId: string; createdAt: Date }[]>> {
  try {
    const user = await requireUser();
    await requireMeetingContext(db, meetingId, user.id);

    const rows = await db
      .select({
        id: notes.id,
        type: notes.type,
        body: notes.body,
        authorId: notes.authorId,
        authorName: users.name,
        createdAt: notes.createdAt,
      })
      .from(notes)
      .innerJoin(users, eq(users.id, notes.authorId))
      .where(and(eq(notes.meetingId, meetingId), eq(notes.status, "published")));

    return { ok: true, data: rows };
  } catch (e) {
    return fromCaught(e);
  }
}
