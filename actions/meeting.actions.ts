"use server";

import { currentUser } from "@clerk/nextjs/server";
import {
  cancelRequestFor,
  createMeetingFor,
  ensurePersonalRoomFor,
  getAccessFor,
  requestToJoinFor,
  respondToRequestFor,
  type MeetingAccess,
  type MeetingUser,
} from "@/lib/meetingAccess";
import { eq } from "drizzle-orm";

import { upsertUserFromClerk } from "@/lib/clerk-sync";
import { db } from "@/lib/db";
import { meetings } from "@/lib/db/schema";
import { getWorkspaceMembership, requireWorkspaceRole, WorkspaceAccessError } from "@/lib/workspace-access";

// Server actions: the signed-in Clerk user is the only identity these ever act as.
// See lib/meetingAccess.ts for how access is enforced -- Stream stays the only
// source of truth for live access; Postgres (meetings table) is a mirror for
// history, written here, not polled.

async function requireUser(): Promise<MeetingUser> {
  const u = await currentUser();
  if (!u) throw new Error("You need to be signed in");
  await upsertUserFromClerk(db, u);
  // Same name the browser client registers with (providers/StreamClientProvider).
  return { id: u.id, name: u.username || u.id, image: u.imageUrl };
}

export async function createMeeting(input: { description?: string; startsAt?: string; workspaceId?: string }) {
  const user = await requireUser();

  if (input.workspaceId) {
    const membership = await getWorkspaceMembership(db, input.workspaceId, user.id);
    if (!membership) throw new WorkspaceAccessError("not_found", "Not a member of this workspace");
  }

  const id = await createMeetingFor(user, input);
  await db
    .insert(meetings)
    .values({
      id,
      workspaceId: input.workspaceId ?? null,
      title: input.description || "Instant Meeting",
      scheduledAt: input.startsAt ? new Date(input.startsAt) : null,
      createdBy: user.id,
    })
    .onConflictDoNothing();
  return id;
}

/**
 * Cancels a *scheduled, not-yet-started* meeting -- so reminder/missed
 * processing (lib/scheduled-notifications.ts) skips it. The creator can
 * always cancel their own meeting; a workspace admin/owner can cancel one
 * in their workspace too (same bar as removing a member).
 */
export async function cancelMeeting(meetingId: string): Promise<void> {
  const user = await requireUser();
  const [meeting] = await db.select().from(meetings).where(eq(meetings.id, meetingId));
  if (!meeting) throw new WorkspaceAccessError("not_found", "Meeting not found");
  if (meeting.startedAt || meeting.endedAt) {
    throw new WorkspaceAccessError("forbidden", "Cannot cancel a meeting that already started");
  }
  if (meeting.createdBy !== user.id) {
    if (!meeting.workspaceId) throw new WorkspaceAccessError("forbidden", "Not permitted to cancel this meeting");
    await requireWorkspaceRole(db, meeting.workspaceId, user.id, "meeting.cancel");
  }
  await db.update(meetings).set({ cancelledAt: new Date() }).where(eq(meetings.id, meetingId));
}

export async function ensurePersonalRoom() {
  const user = await requireUser();
  const id = await ensurePersonalRoomFor(user);
  await db
    .insert(meetings)
    .values({ id, title: "Personal room", createdBy: user.id, isPersonalRoom: true })
    .onConflictDoNothing();
  return id;
}

export async function getMeetingAccess(callId: string): Promise<MeetingAccess> {
  return getAccessFor(await requireUser(), callId);
}

export async function requestToJoin(callId: string): Promise<MeetingAccess> {
  return requestToJoinFor(await requireUser(), callId);
}

export async function cancelJoinRequest(callId: string) {
  return cancelRequestFor(await requireUser(), callId);
}

export async function respondToJoinRequest(callId: string, guestId: string, allow: boolean) {
  return respondToRequestFor(await requireUser(), callId, guestId, allow);
}
