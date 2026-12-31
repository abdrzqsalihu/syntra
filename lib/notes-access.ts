import "server-only";
import { eq, sql } from "drizzle-orm";

import { db } from "@/lib/db";
import { guests, meetingParticipants, meetings, users, type Meeting } from "@/lib/db/schema";
import { COHOST_ROLE, streamClient } from "@/lib/meetingAccess";
import { getWorkspaceMembership } from "@/lib/workspace-access";

/**
 * Who may read a meeting's notes and decisions. Deliberately separate from
 * workspace roles and from meeting-admin rights:
 *
 *   everyone  anyone with access to the meeting -- workspace members (or the
 *             creator of a personal meeting), plus anyone the host admitted to
 *             the call, guests included
 *   selected  the host, plus the Stream user ids in meetings.notes_access
 *   host      the meeting's creator only
 *
 * Changing it requires being the host or a meeting admin of that call.
 * Every notes read path in the app goes through this file.
 */

export type NotesVisibility = "everyone" | "selected" | "host";
export type NotesViewer = { id: string; kind: "user" | "guest" };
type MeetingAcl = Pick<Meeting, "id" | "createdBy" | "workspaceId" | "notesVisibility" | "notesAccess">;

/**
 * The cheap, synchronous part of the rule, for list/aggregate queries where
 * the viewer is already known to be a workspace member (or the creator):
 * for them "everyone" always passes.
 */
export function memberCanReadNotes(m: Pick<MeetingAcl, "createdBy" | "notesVisibility" | "notesAccess">, userId: string): boolean {
  if (m.createdBy === userId) return true;
  if (m.notesVisibility === "host") return false;
  if (m.notesVisibility === "selected") return (m.notesAccess ?? []).includes(userId);
  return true;
}

async function streamMembership(meetingId: string, viewerId: string) {
  try {
    const res = await streamClient().video.call("default", meetingId).get({ members_limit: 100 });
    const me = res.members.find((m) => m.user_id === viewerId);
    return { role: me?.role ?? null, members: res.members };
  } catch {
    return { role: null, members: [] };
  }
}

const ADMITTED = new Set(["admin", COHOST_ROLE, "participant"]);

export async function notesPermissions(meeting: MeetingAcl, viewer: NotesViewer) {
  const isHost = viewer.kind === "user" && meeting.createdBy === viewer.id;

  // Workspace members (or the personal meeting's creator) can write notes; guests are read-only.
  let isMember = false;
  if (viewer.kind === "user") {
    isMember = meeting.workspaceId ? !!(await getWorkspaceMembership(db, meeting.workspaceId, viewer.id)) : meeting.createdBy === viewer.id;
  }

  const stream = await streamMembership(meeting.id, viewer.id);
  const isCohost = stream.role === COHOST_ROLE;
  const admitted = stream.role !== null && ADMITTED.has(stream.role);

  let canRead: boolean;
  if (isHost) canRead = true;
  else if (meeting.notesVisibility === "host") canRead = false;
  else if (meeting.notesVisibility === "selected") canRead = (meeting.notesAccess ?? []).includes(viewer.id);
  else canRead = isMember || admitted;

  return {
    isHost,
    canRead,
    canWrite: canRead && isMember && viewer.kind === "user",
    canManage: isHost || isCohost,
    members: stream.members,
  };
}

/** People who can be granted access: everyone who attended or is on the call, minus the host. */
export async function notesCandidates(meeting: MeetingAcl, streamMembers: { user_id: string; role?: string; user?: { name?: string } }[]) {
  const attended = await db
    .select({ userId: meetingParticipants.userId, guestId: meetingParticipants.guestId, userName: users.name, guestName: guests.name })
    .from(meetingParticipants)
    .leftJoin(users, eq(users.id, meetingParticipants.userId))
    .leftJoin(guests, eq(guests.id, meetingParticipants.guestId))
    .where(eq(meetingParticipants.meetingId, meeting.id));

  const map = new Map<string, { id: string; name: string; guest: boolean }>();
  for (const a of attended) {
    const id = a.userId ?? a.guestId;
    if (id) map.set(id, { id, name: a.userName ?? a.guestName ?? "Someone", guest: !a.userId });
  }
  for (const m of streamMembers) {
    if (m.role === "pending") continue;
    if (!map.has(m.user_id)) map.set(m.user_id, { id: m.user_id, name: m.user?.name || "Someone", guest: !m.user_id.startsWith("user_") });
  }
  // Selected people who aren't otherwise listed (e.g. left before attendance was recorded) stay visible.
  for (const id of meeting.notesAccess ?? []) if (!map.has(id)) map.set(id, { id, name: "Former participant", guest: !id.startsWith("user_") });

  map.delete(meeting.createdBy);
  return [...map.values()].sort((a, b) => a.name.localeCompare(b.name));
}

/** Drops someone from a meeting's notes allow-list (used when they're removed from the call). */
export async function revokeNotesAccess(meetingId: string, streamUserId: string) {
  await db
    .update(meetings)
    .set({ notesAccess: sql`COALESCE(${meetings.notesAccess}, '[]'::jsonb) - ${streamUserId}::text` })
    .where(eq(meetings.id, meetingId));
}
