"use server";

import { eq } from "drizzle-orm";
import { cookies } from "next/headers";

import { createStreamToken } from "@/lib/stream-token";
import { db } from "@/lib/db";
import { guests } from "@/lib/db/schema";
import { createGuestToken, GUEST_COOKIE_MAX_AGE_S, guestCookieName, verifyGuestToken } from "@/lib/guestSession";
import {
  cancelRequestFor,
  meetingRoleFor,
  muteInMeetingFor,
  removeFromMeetingFor,
  respondToRequestFor,
  getAccessFor,
  peekMeetingInfo,
  requestToJoinFor,
  type MeetingAccess,
  type MeetingUser,
} from "@/lib/meetingAccess";
import { rateLimit } from "@/lib/rate-limit";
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

export async function getGuestAccess(meetingId: string): Promise<MeetingAccess> {
  const guest = await readGuest(meetingId);
  if (!guest) return peekMeetingInfo(meetingId); // no session yet -- AccessGate prompts for a name
  return getAccessFor(guest, meetingId);
}

export async function startGuestRequest(meetingId: string, name: string): Promise<MeetingAccess> {
  const trimmed = name.trim().slice(0, 60);
  if (!trimmed) throw new Error("Name is required");

  // This is the one unauthenticated, no-cookie-yet write path in the app --
  // worth a basic limit against repeated anonymous requests for one meeting.
  if (!rateLimit(`guest-request:${meetingId}`, 20, 5 * 60 * 1000)) {
    throw new Error("Too many join requests for this meeting. Try again shortly.");
  }

  let guest = await readGuest(meetingId);
  if (!guest) {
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

export async function guestRemoveFromMeeting(meetingId: string, targetId: string) {
  const guest = await readGuest(meetingId);
  if (!guest) throw new Error("No guest session for this meeting");
  return removeFromMeetingFor(guest, meetingId, targetId);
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
