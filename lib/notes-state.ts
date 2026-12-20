import "server-only";
import { and, eq } from "drizzle-orm";
import { z } from "zod";

import { db } from "@/lib/db";
import { meetings, notes, users } from "@/lib/db/schema";
import { requireMeetingContext } from "@/lib/meeting-continuity-access";
import { notesCandidates, notesPermissions, type NotesViewer, type NotesVisibility } from "@/lib/notes-access";

/**
 * Identity-taking notes helpers. These live in a server-only module (never a
 * "use server" file) because they accept the viewer as a parameter: exported
 * from an actions file they would become client-callable endpoints that
 * trust a client-supplied identity. The session-bound entry points are
 * getNotesState / setNotesVisibility (actions/notes.actions.ts) and
 * guestNotesState / guestSetNotesVisibility (actions/guest.actions.ts).
 */

type ActionResult<T> = { ok: true; data: T } | { ok: false; error: "invalid_input" | "not_found" | "internal_error" };
const err = (error: "invalid_input" | "not_found" | "internal_error") => ({ ok: false as const, error });

export type NotesState = {
  visibility: NotesVisibility;
  canRead: boolean;
  canWrite: boolean;
  canManage: boolean;
  isHost: boolean;
  hostName: string;
  /** Who currently has access when visibility = "selected" (host excluded). */
  access: { id: string; name: string; guest: boolean }[];
  /** Everyone the host or an admin could grant access to; only sent to managers. */
  candidates: { id: string; name: string; guest: boolean }[];
  notes: { id: string; type: "note" | "decision"; body: string; authorName: string; authorId: string; createdAt: Date }[] | null;
};

/** Shared by the member and guest entry points (see actions/guest.actions.ts). */
export async function notesStateFor(meetingId: string, viewer: NotesViewer): Promise<ActionResult<NotesState>> {
  const [meeting] = await db.select().from(meetings).where(eq(meetings.id, meetingId));
  if (!meeting) return err("not_found");

  const perms = await notesPermissions(meeting, viewer);
  // Outsiders (not in the call, not in the workspace, not allowed) learn nothing about the notes.
  const inCall = perms.members.some((m) => m.user_id === viewer.id && m.role !== "pending");
  if (!perms.canRead && !perms.canManage && !inCall) {
    const member = viewer.kind === "user" ? await requireMeetingContext(db, meetingId, viewer.id).then(() => true, () => false) : false;
    if (!member) return err("not_found");
  }

  const [host] = await db.select({ name: users.name }).from(users).where(eq(users.id, meeting.createdBy));
  const candidates = await notesCandidates(meeting, perms.members);
  const accessSet = new Set(meeting.notesAccess ?? []);

  const rows = perms.canRead
    ? await db
        .select({ id: notes.id, type: notes.type, body: notes.body, authorId: notes.authorId, authorName: users.name, createdAt: notes.createdAt })
        .from(notes)
        .innerJoin(users, eq(users.id, notes.authorId))
        .where(and(eq(notes.meetingId, meetingId), eq(notes.status, "published")))
    : null;

  return {
    ok: true,
    data: {
      visibility: meeting.notesVisibility,
      canRead: perms.canRead,
      canWrite: perms.canWrite,
      canManage: perms.canManage,
      isHost: perms.isHost,
      hostName: host?.name ?? "the host",
      access: meeting.notesVisibility === "selected" ? candidates.filter((c) => accessSet.has(c.id)) : [],
      candidates: perms.canManage ? candidates : [],
      notes: rows,
    },
  };
}

const visibilityInput = z.object({
  meetingId: z.string().min(1),
  visibility: z.enum(["everyone", "selected", "host"]),
  access: z.array(z.string().min(1).max(100)).max(200).default([]),
});

/** Shared by member and guest entry points. Host or meeting admin only, enforced here. */
export async function setNotesVisibilityFor(input: unknown, viewer: NotesViewer): Promise<ActionResult<{ id: string }>> {
  const parsed = visibilityInput.safeParse(input);
  if (!parsed.success) return err("invalid_input");
  const { meetingId, visibility, access } = parsed.data;

  const [meeting] = await db.select().from(meetings).where(eq(meetings.id, meetingId));
  if (!meeting) return err("not_found");
  const perms = await notesPermissions(meeting, viewer);
  if (!perms.canManage) return err("not_found");

  await db
    .update(meetings)
    .set({
      notesVisibility: visibility,
      notesAccess: visibility === "selected" ? [...new Set(access)].filter((id) => id !== meeting.createdBy) : [],
    })
    .where(eq(meetings.id, meetingId));
  return { ok: true, data: { id: meetingId } };
}
