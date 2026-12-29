import "server-only";
import { StreamClient } from "@stream-io/node-sdk";
import { and, eq, isNull, sql } from "drizzle-orm";

import { assertCanRecord, participantLimit } from "@/lib/billing/entitlements";
import { db } from "@/lib/db";
import { meetingInvitees, meetings, users } from "@/lib/db/schema";
import { getWorkspaceMembership } from "@/lib/workspace-access";

/**
 * Meeting access control, independent of how the caller was authenticated.
 * The server actions in actions/meeting.actions.ts call these with the signed-in Clerk user.
 *
 * Stream enforces who can join through role grants (see scripts/setup-stream-access.mjs):
 *   admin       the host, added when a meeting is created
 *   participant admitted by the host, can join
 *   pending     asked to join, read-only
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

export const streamClient = () => {
  const apiKey = process.env.NEXT_PUBLIC_STREAM_API_KEY;
  const apiSecret = process.env.STREAM_SECRET_KEY;
  if (!apiKey || !apiSecret) throw new Error("Stream credentials are not configured");
  return new StreamClient(apiKey, apiSecret);
};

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
      // The plan's participant cap, enforced by Stream itself for everyone in the call.
      ...(input.maxParticipants ? { settings_override: { limits: { max_participants: input.maxParticipants } } } : {}),
    },
  });
  return id;
}

// Roles that occupy a seat in the call ("cohost" is COHOST_ROLE below).
const ADMITTED = new Set(["admin", "cohost", "participant"]);

/** The call is at its plan's participant limit. */
export class MeetingFullError extends Error {}

/** Throws when admitting one more person would exceed the meeting plan's participant cap. */
async function assertRoomForOneMore(callId: string, members: { role?: string }[]) {
  const [m] = await db.select({ workspaceId: meetings.workspaceId, createdBy: meetings.createdBy }).from(meetings).where(eq(meetings.id, callId));
  if (!m) return;
  const limit = await participantLimit(m);
  const admitted = members.filter((x) => x.role && ADMITTED.has(x.role)).length;
  if (admitted >= limit) throw new MeetingFullError(`The call is full: ${limit} people is the limit on the organiser's plan.`);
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
    res = await call.get();
  } catch {
    return { status: "notfound" };
  }

  const title = (res.call.custom?.description as string | undefined) || "Meeting";
  const hostName = res.call.created_by?.name || "the host";
  const base = { title, hostName };
  if (await isCancelled(callId)) return { status: "cancelled", ...base, isHost: res.call.created_by?.id === user.id };

  if (res.call.created_by?.id === user.id) {
    const me = res.members.find((m) => m.user_id === user.id);
    if (me?.role !== "admin") {
      await client.upsertUsers([user]);
      await call.updateCallMembers({ update_members: [{ user_id: user.id, role: "admin" }] });
    }
    return { status: "host", ...base };
  }

  const member = res.members.find((m) => m.user_id === user.id);
  if (!member) {
    if (await autoAdmitEligible(user.id, callId).catch(() => false)) {
      try {
        await assertRoomForOneMore(callId, res.members);
        await client.upsertUsers([user]);
        await call.updateCallMembers({ update_members: [{ user_id: user.id, role: "participant" }] });
        return { status: "member", ...base };
      } catch {
        // Full: they wait like anyone else, and the host decides.
      }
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
  const res = await call.get();
  const member = res.members.find((m) => m.user_id === user.id);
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
  const res = await call.get();
  const hostId = res.call.created_by?.id ?? null;
  const me = res.members.find((m) => m.user_id === userId);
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
  const guest = res.members.find((m) => m.user_id === guestId);
  if (!guest || guest.role !== "pending") return { ok: true };
  if (allow) {
    try {
      await assertRoomForOneMore(callId, res.members);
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
  const target = res.members.find((m) => m.user_id === targetId);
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
  const target = res.members.find((m) => m.user_id === targetId);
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
 * Host or meeting admin: start recording, after checking the plan's monthly
 * recording allowance server-side. Nobody holds Stream's start-recording
 * grant directly (scripts/setup-stream-access.mjs), so this is the only way
 * a recording starts; stopping stays a direct Stream call.
 */
export async function startRecordingFor(user: MeetingUser, callId: string) {
  const { call, isHost, isCohost } = await roleOf(callId, user.id);
  if (!isHost && !isCohost) throw new Error("Only the host or a meeting admin can record");
  const [m] = await db.select({ workspaceId: meetings.workspaceId, createdBy: meetings.createdBy }).from(meetings).where(eq(meetings.id, callId));
  if (!m) throw new Error("Meeting not found");
  await assertCanRecord(m);
  await call.startRecording();
}
