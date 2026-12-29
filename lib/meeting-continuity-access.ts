import "server-only";
import { and, eq } from "drizzle-orm";

import type { Database } from "./db/client";
import { meetingParticipants, meetings, type Meeting } from "./db/schema";
import { getWorkspaceMembership, type WorkspaceRole } from "./workspace-access";

/**
 * Authorization for a meeting's continuity data (notes, decisions, tasks,
 * chat) -- shared by every action that touches it, so each one doesn't
 * re-derive "can this person see this meeting" on its own.
 */
export class MeetingAccessError extends Error {
  constructor(
    public readonly code: "not_found" | "forbidden",
    message: string
  ) {
    super(message);
    this.name = "MeetingAccessError";
  }
}

export type MeetingRole = WorkspaceRole | "creator";
export type MeetingContext = { meeting: Meeting; role: MeetingRole };

/** A workspace member (any role) for a workspace meeting, or the creator for a personal one. */
export async function requireMeetingContext(
  db: Pick<Database, "select">,
  meetingId: string,
  userId: string
): Promise<MeetingContext> {
  const [meeting] = await db.select().from(meetings).where(eq(meetings.id, meetingId));
  if (!meeting) throw new MeetingAccessError("not_found", "Meeting not found");

  if (meeting.workspaceId) {
    const membership = await getWorkspaceMembership(db, meeting.workspaceId, userId);
    if (!membership) throw new MeetingAccessError("not_found", "Not a member of this meeting's workspace");
    return { meeting, role: membership.role };
  }

  if (meeting.createdBy !== userId) throw new MeetingAccessError("forbidden", "Not this meeting's owner");
  return { meeting, role: "creator" };
}

/**
 * Read-only access after the meeting for people who attended it with a
 * Syntra account but aren't in its workspace (or aren't the personal
 * meeting's creator): role "attendee". They can open the record, read notes
 * the visibility rules allow, and read tasks; they cannot write, manage, or
 * reach recordings. Writes keep using requireMeetingContext.
 */
export type MeetingReadRole = MeetingRole | "attendee";

export async function requireMeetingReadContext(
  db: Pick<Database, "select">,
  meetingId: string,
  userId: string
): Promise<{ meeting: Meeting; role: MeetingReadRole }> {
  try {
    return await requireMeetingContext(db, meetingId, userId);
  } catch (e) {
    if (!(e instanceof MeetingAccessError)) throw e;
    const [attended] = await db
      .select({ id: meetingParticipants.id })
      .from(meetingParticipants)
      .where(and(eq(meetingParticipants.meetingId, meetingId), eq(meetingParticipants.userId, userId)))
      .limit(1);
    if (!attended) throw e;
    const [meeting] = await db.select().from(meetings).where(eq(meetings.id, meetingId));
    if (!meeting) throw e;
    return { meeting, role: "attendee" };
  }
}

/** Owner/admin of the workspace, or the personal meeting's own creator -- can edit/remove someone else's item. */
export function canManageOthers(role: MeetingRole): boolean {
  return role === "owner" || role === "admin" || role === "creator";
}
