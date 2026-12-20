import "server-only";
import { StreamClient } from "@stream-io/node-sdk";
import { eq, sql } from "drizzle-orm";

import { db } from "@/lib/db";
import { meetings } from "@/lib/db/schema";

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
  | { status: "none" | "pending" | "denied" | "host" | "member"; title: string; hostName: string };

export const streamClient = () => {
  const apiKey = process.env.NEXT_PUBLIC_STREAM_API_KEY;
  const apiSecret = process.env.STREAM_SECRET_KEY;
  if (!apiKey || !apiSecret) throw new Error("Stream credentials are not configured");
  return new StreamClient(apiKey, apiSecret);
};

export async function createMeetingFor(
  user: MeetingUser,
  input: { description?: string; startsAt?: string }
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
    },
  });
  return id;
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

  if (res.call.created_by?.id === user.id) {
    const me = res.members.find((m) => m.user_id === user.id);
    if (me?.role !== "admin") {
      await client.upsertUsers([user]);
      await call.updateCallMembers({ update_members: [{ user_id: user.id, role: "admin" }] });
    }
    return { status: "host", ...base };
  }

  const member = res.members.find((m) => m.user_id === user.id);
  if (!member) return { status: "none", ...base };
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
      status: "none",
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
) {
  const { call, res, isHost, isCohost } = await roleOf(callId, user.id);
  if (!isHost && !isCohost) throw new Error("Only the host or a meeting admin can do this");
  const guest = res.members.find((m) => m.user_id === guestId);
  if (!guest || guest.role !== "pending") return;

  await call.updateCallMembers({
    update_members: [
      allow
        ? { user_id: guestId, role: "participant" }
        : { user_id: guestId, role: "pending", custom: { status: "denied" } },
    ],
  });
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
