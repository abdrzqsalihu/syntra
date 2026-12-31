"use server";

import { currentUser } from "@clerk/nextjs/server";
import {
  admissionsFor,
  cancelRequestFor,
  createMeetingFor,
  ensurePersonalRoomFor,
  getAccessFor,
  requestToJoinFor,
  meetingRoleFor,
  muteInMeetingFor,
  removeFromMeetingFor,
  respondToRequestFor,
  setCohostFor,
  setRejoinFor,
  meetingLimitsFor,
  prepareToJoinFor,
  startRecordingFor,
  stopRecordingFor,
  streamClient,
  type MeetingAccess,
  type MeetingUser,
} from "@/lib/meetingAccess";
import { and, eq, inArray, isNull, sql } from "drizzle-orm";
import { z } from "zod";

import { entitlementMessage, participantLimit } from "@/lib/billing/entitlements";
import { syncMeetingInvitations } from "@/lib/calendar/sync";
import { upsertUserFromClerk } from "@/lib/clerk-sync";
import { displayNameOf } from "@/lib/display-name";
import { db } from "@/lib/db";
import { meetingInvitees, meetings, users } from "@/lib/db/schema";
import { ensureMeetingCode } from "@/lib/meeting-code";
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
  return { id: u.id, name: displayNameOf(u), image: u.imageUrl };
}

const MAX_INVITEES = 50;
const emailList = z.array(z.string().trim().toLowerCase().email().max(254)).max(MAX_INVITEES);
const duration = z.number().int().min(5).max(360);

export async function createMeeting(input: {
  description?: string;
  startsAt?: string;
  workspaceId?: string;
  durationMinutes?: number;
  invitees?: string[];
}) {
  const user = await requireUser();

  if (input.workspaceId) {
    const membership = await getWorkspaceMembership(db, input.workspaceId, user.id);
    if (!membership) throw new WorkspaceAccessError("not_found", "Not a member of this workspace");
  }
  const invitees = [...new Set(emailList.parse(input.invitees ?? []))];
  const minutes = input.durationMinutes === undefined ? 30 : duration.parse(input.durationMinutes);

  const maxParticipants = await participantLimit({ workspaceId: input.workspaceId ?? null, createdBy: user.id });
  const id = await createMeetingFor(user, { ...input, maxParticipants });
  await db
    .insert(meetings)
    .values({
      id,
      workspaceId: input.workspaceId ?? null,
      title: input.description || "Instant Meeting",
      scheduledAt: input.startsAt ? new Date(input.startsAt) : null,
      durationMinutes: minutes,
      createdBy: user.id,
    })
    .onConflictDoNothing();
  // The short public code ("abc-defg-hij") that every link uses.
  const code = (await ensureMeetingCode(id)) ?? id;

  if (invitees.length && input.startsAt) {
    await addInviteeRows(id, user.id, invitees);
    await syncMeetingInvitations(id, "invite").catch((e) => console.error("invitation sync failed", id, e));
  }
  return { id, code };
}

async function addInviteeRows(meetingId: string, invitedBy: string, emails: string[]) {
  if (!emails.length) return;
  const known = await db.select({ id: users.id, email: users.email, name: users.name }).from(users).where(inArray(sql`lower(${users.email})`, emails));
  const byEmail = new Map(known.map((k) => [k.email.toLowerCase(), k]));
  await db
    .insert(meetingInvitees)
    .values(emails.map((email) => ({ meetingId, email, invitedBy, userId: byEmail.get(email)?.id ?? null, name: byEmail.get(email)?.name ?? null })))
    .onConflictDoUpdate({ target: [meetingInvitees.meetingId, meetingInvitees.email], set: { removedAt: null } });
}

/** Creator, or a workspace owner/admin for a workspace meeting: the same bar as cancelling. */
async function requireOrganizer(meetingId: string, userId: string) {
  const [meeting] = await db.select().from(meetings).where(eq(meetings.id, meetingId));
  if (!meeting) throw new WorkspaceAccessError("not_found", "Meeting not found");
  if (meeting.createdBy !== userId) {
    if (!meeting.workspaceId) throw new WorkspaceAccessError("forbidden", "Not permitted to change this meeting");
    await requireWorkspaceRole(db, meeting.workspaceId, userId, "meeting.cancel");
  }
  if (meeting.startedAt || meeting.endedAt || meeting.cancelledAt) {
    throw new WorkspaceAccessError("forbidden", "This meeting can no longer be changed");
  }
  return meeting;
}

/** Invitees of a scheduled meeting, for the organiser's edit view and the record page. */
export async function listMeetingInvitees(meetingId: string) {
  const user = await requireUser();
  const [meeting] = await db.select().from(meetings).where(eq(meetings.id, meetingId));
  if (!meeting) return [];
  const allowed =
    meeting.createdBy === user.id || (meeting.workspaceId ? !!(await getWorkspaceMembership(db, meeting.workspaceId, user.id)) : false);
  if (!allowed) return [];
  return db
    .select({ email: meetingInvitees.email, name: meetingInvitees.name, hasAccount: sql<boolean>`${meetingInvitees.userId} IS NOT NULL` })
    .from(meetingInvitees)
    .where(and(eq(meetingInvitees.meetingId, meetingId), isNull(meetingInvitees.removedAt)));
}

/**
 * Moves a scheduled meeting. Bumps the calendar sequence so every calendar
 * updates the same event, resets reminder state, and tells invitees once.
 */
export async function rescheduleMeeting(input: { meetingId: string; startsAt: string; durationMinutes?: number; title?: string }) {
  const user = await requireUser();
  const meeting = await requireOrganizer(input.meetingId, user.id);
  const when = new Date(input.startsAt);
  if (Number.isNaN(when.getTime()) || when.getTime() < Date.now() - 60_000) throw new Error("Pick a time in the future");
  await db
    .update(meetings)
    .set({
      scheduledAt: when,
      durationMinutes: input.durationMinutes === undefined ? meeting.durationMinutes : duration.parse(input.durationMinutes),
      title: input.title?.trim() ? input.title.trim().slice(0, 120) : meeting.title,
      calendarSequence: sql`${meetings.calendarSequence} + 1`,
      reminderSentForScheduledAt: null,
      missedNotifiedForScheduledAt: null,
    })
    .where(eq(meetings.id, meeting.id));
  await streamCallStartsAt(meeting.id, when);
  await syncMeetingInvitations(meeting.id, "update").catch((e) => console.error("reschedule sync failed", meeting.id, e));
}

async function streamCallStartsAt(id: string, when: Date) {
  try {
    await streamClient().video.call("default", id).update({ starts_at: when });
  } catch (e) {
    console.warn("Stream starts_at update failed", id, e);
  }
}

/** Replaces the invitee list: newcomers get an invitation, removed people a cancellation. */
export async function setMeetingInvitees(input: { meetingId: string; emails: string[] }) {
  const user = await requireUser();
  const meeting = await requireOrganizer(input.meetingId, user.id);
  const next = [...new Set(emailList.parse(input.emails))];
  const current = await db.select().from(meetingInvitees).where(and(eq(meetingInvitees.meetingId, meeting.id), isNull(meetingInvitees.removedAt)));
  const currentSet = new Set(current.map((c) => c.email));
  const added = next.filter((e) => !currentSet.has(e));
  const removed = current.filter((c) => !next.includes(c.email)).map((c) => c.email);

  if (removed.length) {
    await db
      .update(meetingInvitees)
      .set({ removedAt: new Date() })
      .where(and(eq(meetingInvitees.meetingId, meeting.id), inArray(meetingInvitees.email, removed)));
  }
  await addInviteeRows(meeting.id, user.id, added);
  if (!meeting.scheduledAt) return;
  if (added.length || removed.length) {
    // One sequence bump per change, so the provider/ics update carries the new attendee list.
    await db.update(meetings).set({ calendarSequence: sql`${meetings.calendarSequence} + 1` }).where(eq(meetings.id, meeting.id));
  }
  if (removed.length) await syncMeetingInvitations(meeting.id, "cancel", { onlyEmails: removed }).catch(() => {});
  if (added.length) await syncMeetingInvitations(meeting.id, "invite", { onlyEmails: added }).catch(() => {});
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
  await db
    .update(meetings)
    .set({ cancelledAt: new Date(), calendarSequence: sql`${meetings.calendarSequence} + 1` })
    .where(eq(meetings.id, meetingId));
  // Closed at Stream too, so someone already admitted can't open it from there.
  await streamClient()
    .video.call("default", meetingId)
    .end()
    .catch((e) => console.warn("closing a cancelled call failed", meetingId, e));
  await syncMeetingInvitations(meetingId, "cancel").catch((e) => console.error("cancellation sync failed", meetingId, e));
}

export async function ensurePersonalRoom() {
  const user = await requireUser();
  const id = await ensurePersonalRoomFor(user);
  await db
    .insert(meetings)
    .values({ id, title: "Personal room", createdBy: user.id, isPersonalRoom: true })
    .onConflictDoNothing();
  // Permanent: the personal room keeps the same code forever.
  const code = (await ensureMeetingCode(id)) ?? id;
  return { id, code };
}

export async function getMeetingAccess(callId: string, arriving = false): Promise<MeetingAccess> {
  return getAccessFor(await requireUser(), callId, arriving === true);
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

/** Host or meeting admin: who is at the door, and who was turned away. Null for anyone else. */
export async function getAdmissions(callId: string) {
  return admissionsFor(await requireUser(), callId);
}

/** Host or meeting admin: let someone turned away ask again, or keep them out. */
export async function setCanRejoin(callId: string, targetId: string, allow: boolean) {
  return setRejoinFor(await requireUser(), callId, targetId, allow === true);
}

// ——— Meeting-level administration (this call only; never workspace roles) ———

export async function getMyMeetingRole(callId: string) {
  return meetingRoleFor(await requireUser(), callId);
}

/** Host only: appoint (makeAdmin = true) or revoke a meeting admin. */
export async function setMeetingAdmin(callId: string, targetId: string, makeAdmin: boolean) {
  return setCohostFor(await requireUser(), callId, targetId, makeAdmin);
}

/** Host or meeting admin: remove someone from this call. */
export async function removeFromMeeting(callId: string, targetId: string) {
  return removeFromMeetingFor(await requireUser(), callId, targetId);
}

/** Host or meeting admin: mute one person, or "all". */
export async function muteInMeeting(callId: string, targetId: string | "all") {
  return muteInMeetingFor(await requireUser(), callId, targetId);
}

/** Host or meeting admin: start recording (role and plan allowance checked on the server). */
export async function startMeetingRecording(callId: string): Promise<{ ok: true } | { ok: false; message: string }> {
  try {
    await startRecordingFor(await requireUser(), callId);
    return { ok: true };
  } catch (e) {
    return { ok: false, message: entitlementMessage(e) ?? (e instanceof Error ? e.message : "Couldn't start recording") };
  }
}

/** Host or meeting admin: stop the recording. */
export async function stopMeetingRecording(callId: string): Promise<{ ok: true } | { ok: false; message: string }> {
  try {
    await stopRecordingFor(await requireUser(), callId);
    return { ok: true };
  } catch (e) {
    return { ok: false, message: e instanceof Error ? e.message : "Couldn't stop recording" };
  }
}

/** Right before joining: access, time left and a seat in the call. */
export async function prepareToJoin(callId: string) {
  return prepareToJoinFor(await requireUser(), callId);
}

export async function getMeetingLimits(callId: string) {
  return meetingLimitsFor(await requireUser(), callId);
}
