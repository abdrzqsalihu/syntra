import "server-only";
import { eq } from "drizzle-orm";

import type { Database } from "./db/client";
import { meetings, type Meeting } from "./db/schema";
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

/** Owner/admin of the workspace, or the personal meeting's own creator -- can edit/remove someone else's item. */
export function canManageOthers(role: MeetingRole): boolean {
  return role === "owner" || role === "admin" || role === "creator";
}
