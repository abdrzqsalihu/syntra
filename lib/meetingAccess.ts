import "server-only";
import type { StreamCall } from "@stream-io/node-sdk";
import { and, eq, inArray, isNull, sql } from "drizzle-orm";

import { meetingPlan, participantLimit } from "@/lib/billing/entitlements";
import { db } from "@/lib/db";
import { meetingInvitees, meetings, users } from "@/lib/db/schema";
import {
  enforceLimits,
  hasSeat,
  MAX_MEETING_SECONDS,
  noteSessionStarted,
  seatsTaken,
  secondsLeft,
  SESSION_GAP_MS,
  streamLimits,
  syncStreamLimits,
  takeSeat,
  type LiveLimits,
} from "@/lib/meeting-limits";
import { startTake, stopRecordingIn } from "@/lib/recordings";
import { kickFromCall, streamCall, streamClient } from "@/lib/stream-client";
import { getWorkspaceMembership } from "@/lib/workspace-access";

/**
 * Meeting access control, independent of how the caller was authenticated.
 * The server actions in actions/meeting.actions.ts call these with the signed-in Clerk user.
 *
 * Stream enforces who can join through role grants (see scripts/setup-stream-access.mjs):
 *   admin       the host, added when a meeting is created
 *   cohost      a meeting admin the host appointed
 *   participant admitted by the host, can join
 *   pending     asked to join, no permissions
 * Everyone else has no join permission, so the browser cannot bypass this.
 */

export type MeetingUser = { id: string; name: string; image?: string };

export type MeetingAccess =
  | { status: "notfound" }
  | { status: "none" | "pending" | "denied" | "host" | "member" | "cancelled"; title: string; hostName: string; isHost?: boolean };

/** A cancelled meeting can't be joined by anyone, the host included. */
async function isCancelled(callId: string) {
  const [m] = await db.select({ cancelledAt: meetings.cancelledAt }).from(meetings).where(eq(meetings.id, callId));
  return !!m?.cancelledAt;
}

export { streamClient };

// Stream returns only the first members of a call; nobody admitted may be missed because the list was cut.
const MEMBERS = 100;

/** One person's membership of a call, wherever they are in its list. */
async function memberOf(call: StreamCall, members: { user_id: string; role?: string; custom?: Record<string, unknown> }[], userId: string) {
  const listed = members.find((m) => m.user_id === userId);
  if (listed || members.length < MEMBERS) return listed;
  return (await call.queryMembers({ filter_conditions: { user_id: userId }, limit: 1 })).members[0];
}

export async function createMeetingFor(
  user: MeetingUser,
  input: { description?: string; startsAt?: string; maxParticipants?: number }
) {
  const client = streamClient();
  await client.upsertUsers([user]);

  const id = crypto.randomUUID();
  await client.video.call("default", id).getOrCreate({
    data: {
      created_by_id: user.id,
      starts_at: input.startsAt ? new Date(input.startsAt) : new Date(),
      custom: { description: input.description || "Instant Meeting" },
      members: [{ user_id: user.id, role: "admin" }],
      // The plan's participant cap and the maximum length, held by Stream itself as well (lib/meeting-limits.ts).
      ...(input.maxParticipants ? { settings_override: { limits: streamLimits(input.maxParticipants, MAX_MEETING_SECONDS) } } : {}),
    },
  });
  return id;
}

/** The call is at its plan's participant limit. */
export class MeetingFullError extends Error {}

/** Throws when the call already holds as many people as its plan allows. The seat itself is taken on joining (prepareToJoinFor). */
async function assertRoomForOneMore(callId: string) {
  const [m] = await db.select({ workspaceId: meetings.workspaceId, createdBy: meetings.createdBy }).from(meetings).where(eq(meetings.id, callId));
  if (!m) return;
  const limit = await participantLimit(m);
  if ((await seatsTaken(callId)) >= limit) throw new MeetingFullError(`The call is full: ${limit} people is the limit on the organiser's plan.`);
}

/**
 * Who skips the waiting room: members of the meeting's workspace, and people
 * the organiser invited who have a Syntra account. Guests and anyone else
 * keep the waiting room. Someone the host removed or denied is never
 * re-admitted automatically (they are no longer "none").
 */
async function autoAdmitEligible(userId: string, callId: string): Promise<boolean> {
  const [m] = await db.select({ workspaceId: meetings.workspaceId, cancelledAt: meetings.cancelledAt }).from(meetings).where(eq(meetings.id, callId));
  if (!m || m.cancelledAt) return false;
  if (m.workspaceId && (await getWorkspaceMembership(db, m.workspaceId, userId))) return true;
  const [u] = await db.select({ email: users.email }).from(users).where(eq(users.id, userId));
  const [inv] = await db
    .select({ id: meetingInvitees.id })
    .from(meetingInvitees)
    .where(
      and(
        eq(meetingInvitees.meetingId, callId),
        isNull(meetingInvitees.removedAt),
        u ? sql`(${meetingInvitees.userId} = ${userId} OR lower(${meetingInvitees.email}) = lower(${u.email}))` : eq(meetingInvitees.userId, userId)
      )
    )
    .limit(1);
  return !!inv;
}

/** The personal room is a permanent meeting whose id is the owner's user id. */
export async function ensurePersonalRoomFor(user: MeetingUser) {
  const client = streamClient();
  await client.upsertUsers([user]);

  const call = client.video.call("default", user.id);
  await call.getOrCreate({
    data: {
      created_by_id: user.id,
      starts_at: new Date(),
      members: [{ user_id: user.id, role: "admin" }],
    },
  });
  await call.updateCallMembers({ update_members: [{ user_id: user.id, role: "admin" }] });
  return user.id;
}

/** Reads a user's access to a meeting. Hosts of older meetings are registered as admins here. */
export async function getAccessFor(user: MeetingUser, callId: string): Promise<MeetingAccess> {
  const client = streamClient();
  const call = client.video.call("default", callId);

  let res;
  try {
    res = await call.get({ members_limit: MEMBERS });
  } catch {
    return { status: "notfound" };
  }

  const title = (res.call.custom?.description as string | undefined) || "Meeting";
  const hostName = res.call.created_by?.name || "the host";
  const base = { title, hostName };
  if (await isCancelled(callId)) return { status: "cancelled", ...base, isHost: res.call.created_by?.id === user.id };

  if (res.call.created_by?.id === user.id) {
    const me = await memberOf(call, res.members, user.id);
    if (me?.role !== "admin") {
      await client.upsertUsers([user]);
      await call.updateCallMembers({ update_members: [{ user_id: user.id, role: "admin" }] });
    }
    return { status: "host", ...base };
  }

  const member = await memberOf(call, res.members, user.id);
  if (!member) {
    if (await autoAdmitEligible(user.id, callId).catch(() => false)) {
      await client.upsertUsers([user]);
      await call.updateCallMembers({ update_members: [{ user_id: user.id, role: "participant" }] });
      return { status: "member", ...base };
    }
    return { status: "none", ...base };
  }
  if (member.role === "pending") {
    return { status: member.custom?.status === "denied" ? "denied" : "pending", ...base };
  }
  return { status: "member", ...base };
}

/** Title/host name for a meeting, with no user identity required -- a guest with no session yet still needs these to render the gate. */
export async function peekMeetingInfo(callId: string): Promise<MeetingAccess> {
  const client = streamClient();
  try {
    const res = await client.video.call("default", callId).get();
    return {
      status: (await isCancelled(callId)) ? "cancelled" : "none",
      title: (res.call.custom?.description as string | undefined) || "Meeting",
      hostName: res.call.created_by?.name || "the host",
    };
  } catch {
    return { status: "notfound" };
  }
}

/** Asks the host to let a user in. The user gets no join permission until the host admits them. */
export async function requestToJoinFor(user: MeetingUser, callId: string): Promise<MeetingAccess> {
  const access = await getAccessFor(user, callId);
  // Hosts and admitted members are already in; a denied request stays denied.
  if (access.status !== "none") return access;

  const client = streamClient();
  await client.upsertUsers([user]);
  await client.video.call("default", callId).updateCallMembers({
    update_members: [
      { user_id: user.id, role: "pending", custom: { status: "pending", requestedAt: Date.now() } },
    ],
  });
  return { ...access, status: "pending" };
}

/** Withdraws a user's own pending request. */
export async function cancelRequestFor(user: MeetingUser, callId: string) {
  const call = streamClient().video.call("default", callId);
  const res = await call.get({ members_limit: MEMBERS });
  const member = await memberOf(call, res.members, user.id);
  if (member?.role === "pending") {
    await call.updateCallMembers({ remove_members: [user.id] });
  }
}

/**
 * Meeting-level roles, stored as Stream call-member roles (so they take effect
 * in real time and Stream itself enforces the grants):
 *   admin        the host -- whoever created the call; ultimate owner
 *   cohost       a meeting admin the host appointed (member or guest alike)
 *   participant  admitted, ordinary
 *   pending      waiting in the lobby (custom.status "denied"/"removed" when turned away)
 * These never touch workspace roles and exist only on this one call.
 */
export const COHOST_ROLE = "cohost";

export type MeetingRoleInfo = { isHost: boolean; isCohost: boolean; hostId: string | null };

async function roleOf(callId: string, userId: string) {
  const call = streamClient().video.call("default", callId);
  const res = await call.get({ members_limit: MEMBERS });
  const hostId = res.call.created_by?.id ?? null;
  const me = await memberOf(call, res.members, userId);
  return { call, res, hostId, isHost: hostId === userId, isCohost: me?.role === COHOST_ROLE };
}

/** The caller's role in one meeting. */
export async function meetingRoleFor(user: MeetingUser, callId: string): Promise<MeetingRoleInfo> {
  try {
    const r = await roleOf(callId, user.id);
    return { isHost: r.isHost, isCohost: r.isCohost, hostId: r.hostId };
  } catch {
    return { isHost: false, isCohost: false, hostId: null };
  }
}

/** Host or meeting admin: admit or deny someone who asked to join. */
export async function respondToRequestFor(
  user: MeetingUser,
  callId: string,
  guestId: string,
  allow: boolean
): Promise<{ ok: true } | { ok: false; message: string }> {
  const { call, res, isHost, isCohost } = await roleOf(callId, user.id);
  if (!isHost && !isCohost) throw new Error("Only the host or a meeting admin can do this");
  const guest = await memberOf(call, res.members, guestId);
  if (!guest || guest.role !== "pending") return { ok: true };
  if (allow) {
    try {
      await assertRoomForOneMore(callId);
    } catch (e) {
      // Returned, not thrown, so the host sees why (server-action errors are hidden in production).
      if (e instanceof MeetingFullError) return { ok: false, message: e.message };
      throw e;
    }
  }

  await call.updateCallMembers({
    update_members: [
      allow
        ? { user_id: guestId, role: "participant" }
        : { user_id: guestId, role: "pending", custom: { status: "denied" } },
    ],
  });
  return { ok: true };
}

/**
 * Host only: appoint or revoke a meeting admin. Works for any admitted member,
 * signed-in or guest -- no workspace membership involved. The host can never
 * be targeted, and admins cannot call this, so they can't escalate themselves
 * or transfer ownership.
 */
export async function setCohostFor(user: MeetingUser, callId: string, targetId: string, makeAdmin: boolean) {
  const { call, res, isHost, hostId } = await roleOf(callId, user.id);
  if (!isHost) throw new Error("Only the host can change meeting admins");
  if (targetId === hostId) throw new Error("The host's role can't be changed");
  const target = await memberOf(call, res.members, targetId);
  if (!target || (target.role !== "participant" && target.role !== COHOST_ROLE)) {
    throw new Error("That person isn't in this meeting");
  }
  await call.updateCallMembers({
    update_members: [{ user_id: targetId, role: makeAdmin ? COHOST_ROLE : "participant" }],
  });
}

/**
 * Host or meeting admin: remove someone from the call. They lose join
 * permission (back to pending, marked removed) and are blocked from this call
 * so their live session ends. Admins can't remove the host or another admin.
 */
export async function removeFromMeetingFor(user: MeetingUser, callId: string, targetId: string) {
  const { call, res, isHost, isCohost, hostId } = await roleOf(callId, user.id);
  if (!isHost && !isCohost) throw new Error("Only the host or a meeting admin can remove people");
  if (targetId === hostId || targetId === user.id) throw new Error("That person can't be removed");
  const target = await memberOf(call, res.members, targetId);
  if (!isHost && target?.role === COHOST_ROLE) throw new Error("Only the host can remove a meeting admin");

  await call.updateCallMembers({
    update_members: [{ user_id: targetId, role: "pending", custom: { status: "denied", removed: true } }],
  });
  await call.blockUser({ user_id: targetId }).catch(() => {});
  // Someone removed from the call also loses any individual notes access they were given.
  await db
    .update(meetings)
    .set({ notesAccess: sql`COALESCE(${meetings.notesAccess}, '[]'::jsonb) - ${targetId}::text` })
    .where(eq(meetings.id, callId))
    .catch(() => {});
}

/** Host or meeting admin: mute one person's microphone, or everyone's (except the host). */
export async function muteInMeetingFor(user: MeetingUser, callId: string, targetId: string | "all") {
  const { call, isHost, isCohost, hostId } = await roleOf(callId, user.id);
  if (!isHost && !isCohost) throw new Error("Only the host or a meeting admin can mute people");
  if (targetId === "all") {
    await call.muteUsers({ mute_all_users: true, audio: true, muted_by_id: user.id });
    return;
  }
  if (targetId === hostId && !isHost) throw new Error("The host can't be muted by an admin");
  await call.muteUsers({ user_ids: [targetId], audio: true, muted_by_id: user.id });
}

/**
 * Host or meeting admin: start or stop recording. Nobody holds Stream's own
 * start-recording or stop-recording grant (scripts/setup-stream-access.mjs),
 * so this is the only way in, and the allowance is reserved before Stream is
 * asked (lib/recordings.ts).
 */
export async function startRecordingFor(user: MeetingUser, callId: string) {
  const { isHost, isCohost } = await roleOf(callId, user.id);
  if (!isHost && !isCohost) throw new Error("Only the host or a meeting admin can record");
  const [m] = await db.select().from(meetings).where(eq(meetings.id, callId));
  if (!m) throw new Error("Meeting not found");
  // Someone who has left the workspace still hosts the calls they made, but can't spend its recording hours.
  if (isHost && m.workspaceId && !(await getWorkspaceMembership(db, m.workspaceId, user.id))) throw new Error("Only members of this workspace can record its meetings");
  const left = secondsLeft(m);
  if (left < 60) throw new Error("This meeting is about to end");
  await startTake(m, left);
}

export async function stopRecordingFor(user: MeetingUser, callId: string) {
  const { isHost, isCohost } = await roleOf(callId, user.id);
  if (!isHost && !isCohost) throw new Error("Only the host or a meeting admin can stop the recording");
  if (!(await stopRecordingIn(callId, "host"))) throw new Error("Recording couldn't be stopped. Try again in a moment.");
}

/**
 * The last step before joining: the meeting still open, time left, and a
 * place in the call. Returned, not thrown, so the visitor sees the reason.
 */
export async function prepareToJoinFor(user: MeetingUser, callId: string): Promise<{ ok: true } | { ok: false; title: string; message: string }> {
  const access = await getAccessFor(user, callId);
  if (access.status !== "host" && access.status !== "member") {
    return { ok: false, title: "You can't join yet", message: access.status === "cancelled" ? "This meeting was cancelled." : "The host hasn't let you into this meeting." };
  }
  const load = async () => (await db.select().from(meetings).where(eq(meetings.id, callId)))[0];
  let m = await load();
  if (!m) return { ok: true }; // a call from before Syntra kept its own record; Stream's grants decide

  const { call } = await streamCall(callId).get({ members_limit: 1 });
  if (call.ended_at && !m.isPersonalRoom) return { ok: false, title: "This meeting has ended", message: "Start a new meeting to carry on." };

  const session = call.session && !call.session.ended_at && call.session.participants.length ? call.session : undefined;
  if (session?.started_at) {
    await noteSessionStarted(callId, session.id, new Date(session.started_at));
    m = (await load()) ?? m;
  }
  if (secondsLeft(m) <= 0) {
    return {
      ok: false,
      title: "This meeting reached its time limit",
      message: `Calls can last ${MAX_MEETING_SECONDS / 3600} hours. ${m.isPersonalRoom ? `The room opens again ${SESSION_GAP_MS / 60_000} minutes after everyone has left.` : "Start a new meeting to carry on."}`,
    };
  }

  const { limits } = await meetingPlan(m);
  if (!(await takeSeat(callId, user.id, limits.maxParticipants, session))) {
    return { ok: false, title: "The call is full", message: `${limits.maxParticipants} people is the limit on the organiser's plan. You can join when someone leaves.` };
  }
  await syncStreamLimits(m, limits.maxParticipants, call.settings?.limits, session?.started_at ? new Date(session.started_at) : null).catch((e) => console.error("updating call limits failed", callId, e));
  return { ok: true };
}

/** Time left in the call and its recording, for someone in it. Applies a limit that has been reached. */
export async function meetingLimitsFor(user: MeetingUser, callId: string): Promise<LiveLimits> {
  if (!(await hasSeat(callId, user.id))) return { endsInS: null, recordingEndsInS: null };
  return enforceLimits(callId);
}

/** Someone left or was removed from a workspace: they lose the places they were given in its calls, but keep calls they host. */
export async function revokeWorkspaceCallsFor(workspaceId: string, userId: string): Promise<void> {
  const { calls } = await streamClient().video.queryCalls({ filter_conditions: { members: { $in: [userId] } }, sort: [{ field: "created_at", direction: -1 }], limit: 100 });
  const mine = calls.filter((c) => c.call.created_by?.id !== userId && !c.call.ended_at);
  if (!mine.length) return;
  const rows = await db
    .select({ id: meetings.id })
    .from(meetings)
    .where(and(eq(meetings.workspaceId, workspaceId), inArray(meetings.id, mine.map((c) => c.call.id))));
  for (const { id } of rows) {
    await streamCall(id).updateCallMembers({ remove_members: [userId] });
    const live = mine.find((c) => c.call.id === id)?.call.session?.participants.some((p) => p.user.id === userId);
    if (live) await kickFromCall(id, userId);
  }
}
