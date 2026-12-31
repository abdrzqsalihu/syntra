"use server";

import { eq } from "drizzle-orm";
import { cookies } from "next/headers";

import { createStreamToken } from "@/lib/stream-token";
import { db } from "@/lib/db";
import { guests } from "@/lib/db/schema";
import { createGuestToken, GUEST_COOKIE_MAX_AGE_S, guestCookieName, verifyGuestToken } from "@/lib/guestSession";
import {
  admissionsFor,
  cancelRequestFor,
  meetingRoleFor,
  muteInMeetingFor,
  removeFromMeetingFor,
  respondToRequestFor,
  getAccessFor,
  peekMeetingInfo,
  requestToJoinFor,
  setRejoinFor,
  type MeetingAccess,
  type MeetingUser,
  meetingLimitsFor,
  prepareToJoinFor,
  startRecordingFor,
  stopRecordingFor,
} from "@/lib/meetingAccess";
import { clientIp, rateLimit } from "@/lib/rate-limit";
import { entitlementMessage } from "@/lib/billing/entitlements";
import { notesStateFor, setNotesVisibilityFor } from "@/lib/notes-state";

/**
 * Account-free guest access. The guest's token is scoped to one meeting (it
 * carries that meeting's id and is checked against it) and cookie-scoped to
 * that meeting's path, so it's never sent to, or valid for, any other
 * meeting or any workspace route. Guests never call `currentUser()`-gated
 * actions (workspace.actions.ts, meeting.actions.ts), so they have no path
 * to workspace resources at all -- this is structural, not a separate check.
 */

async function readGuest(meetingId: string): Promise<MeetingUser | null> {
  const store = await cookies();
  const token = store.get(guestCookieName(meetingId))?.value;
  if (!token) return null;

  const verified = verifyGuestToken(token, meetingId);
  if (!verified) return null;

  const [row] = await db.select().from(guests).where(eq(guests.id, verified.guestId));
  if (!row) return null;
  return { id: row.id, name: row.name };
}

export async function getGuestAccess(meetingId: string, arriving = false): Promise<MeetingAccess> {
  const guest = await readGuest(meetingId);
  if (!guest) return peekMeetingInfo(meetingId); // no session yet -- AccessGate prompts for a name
  return getAccessFor(guest, meetingId, arriving === true);
}

export async function startGuestRequest(meetingId: string, name: string): Promise<MeetingAccess> {
  const trimmed = name.trim().slice(0, 60);

  // This is the one unauthenticated, no-cookie-yet write path in the app.
  // Limited per visitor (so one person spamming a link can't lock real
  // guests out of the meeting) with a looser ceiling per meeting.
  const ip = await clientIp();
  const windowMs = 5 * 60 * 1000;
  if (!(await rateLimit(`guest-request:${meetingId}:${ip}`, 10, windowMs)) || !(await rateLimit(`guest-request:${meetingId}`, 100, windowMs))) {
    throw new Error("Too many join requests for this meeting. Try again shortly.");
  }

  let guest = await readGuest(meetingId);
  if (!guest) {
    if (!trimmed) throw new Error("Name is required"); // someone coming back is already known
    const [row] = await db.insert(guests).values({ name: trimmed }).returning({ id: guests.id, name: guests.name });
    guest = { id: row.id, name: row.name };

    const store = await cookies();
    store.set(guestCookieName(meetingId), createGuestToken(guest.id, meetingId), {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      // Scoped to the room route (code or legacy id both live under /meeting);
      // the cookie name and the signed token are still bound to this one meeting.
      path: "/meeting",
      maxAge: GUEST_COOKIE_MAX_AGE_S,
    });
  }

  return requestToJoinFor(guest, meetingId);
}

export async function cancelGuestRequest(meetingId: string): Promise<void> {
  const guest = await readGuest(meetingId);
  if (!guest) return;
  await cancelRequestFor(guest, meetingId);
}

export async function guestStreamToken(meetingId: string): Promise<string> {
  const guest = await readGuest(meetingId);
  if (!guest) throw new Error("No guest session for this meeting");
  return createStreamToken(guest.id);
}

export async function getGuestIdentity(meetingId: string): Promise<MeetingUser | null> {
  return readGuest(meetingId);
}

// ——— A guest can be a meeting admin too (appointed by the host). Same rules,
// identity from the guest's meeting-scoped cookie instead of Clerk. ———

export async function guestMeetingRole(meetingId: string) {
  const guest = await readGuest(meetingId);
  if (!guest) return { isHost: false, isCohost: false, hostId: null };
  return meetingRoleFor(guest, meetingId);
}

export async function guestRespondToJoinRequest(meetingId: string, targetId: string, allow: boolean) {
  const guest = await readGuest(meetingId);
  if (!guest) throw new Error("No guest session for this meeting");
  return respondToRequestFor(guest, meetingId, targetId, allow);
}

export async function guestAdmissions(meetingId: string) {
  const guest = await readGuest(meetingId);
  return guest ? admissionsFor(guest, meetingId) : null;
}

export async function guestSetCanRejoin(meetingId: string, targetId: string, allow: boolean) {
  const guest = await readGuest(meetingId);
  if (!guest) throw new Error("No guest session for this meeting");
  return setRejoinFor(guest, meetingId, targetId, allow === true);
}

export async function guestRemoveFromMeeting(meetingId: string, targetId: string) {
  const guest = await readGuest(meetingId);
  if (!guest) throw new Error("No guest session for this meeting");
  return removeFromMeetingFor(guest, meetingId, targetId);
}

export async function guestStartRecording(meetingId: string): Promise<{ ok: true } | { ok: false; message: string }> {
  const guest = await readGuest(meetingId);
  if (!guest) return { ok: false, message: "No guest session for this meeting" };
  try {
    await startRecordingFor(guest, meetingId);
    return { ok: true };
  } catch (e) {
    return { ok: false, message: entitlementMessage(e) ?? (e instanceof Error ? e.message : "Couldn't start recording") };
  }
}

export async function guestStopRecording(meetingId: string): Promise<{ ok: true } | { ok: false; message: string }> {
  const guest = await readGuest(meetingId);
  if (!guest) return { ok: false, message: "No guest session for this meeting" };
  try {
    await stopRecordingFor(guest, meetingId);
    return { ok: true };
  } catch (e) {
    return { ok: false, message: e instanceof Error ? e.message : "Couldn't stop recording" };
  }
}

export async function guestPrepareToJoin(meetingId: string): ReturnType<typeof prepareToJoinFor> {
  const guest = await readGuest(meetingId);
  if (!guest) return { ok: false, title: "You can't join yet", message: "Your guest session has ended. Ask to join again." };
  return prepareToJoinFor(guest, meetingId);
}

export async function guestMeetingLimits(meetingId: string): ReturnType<typeof meetingLimitsFor> {
  const guest = await readGuest(meetingId);
  if (!guest) return { endsInS: null, recordingEndsInS: null };
  return meetingLimitsFor(guest, meetingId);
}

export async function guestMuteInMeeting(meetingId: string, targetId: string | "all") {
  const guest = await readGuest(meetingId);
  if (!guest) throw new Error("No guest session for this meeting");
  return muteInMeetingFor(guest, meetingId, targetId);
}

// ——— Notes for guests: read-only unless the host granted access; a guest
// meeting admin can also change visibility. Same rules as members. ———

export async function guestNotesState(meetingId: string) {
  const guest = await readGuest(meetingId);
  if (!guest) return { ok: false as const, error: "not_found" as const };
  return notesStateFor(meetingId, { id: guest.id, kind: "guest" });
}

export async function guestSetNotesVisibility(input: { meetingId: string; visibility: "everyone" | "selected" | "host"; access: string[] }) {
  const guest = await readGuest(input.meetingId);
  if (!guest) return { ok: false as const, error: "not_found" as const };
  return setNotesVisibilityFor(input, { id: guest.id, kind: "guest" });
}
