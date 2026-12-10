"use server";

import { eq } from "drizzle-orm";
import { cookies } from "next/headers";

import { createStreamToken } from "@/actions/stream.actions";
import { db } from "@/lib/db";
import { guests } from "@/lib/db/schema";
import { createGuestToken, GUEST_COOKIE_MAX_AGE_S, guestCookieName, verifyGuestToken } from "@/lib/guestSession";
import {
  cancelRequestFor,
  getAccessFor,
  peekMeetingInfo,
  requestToJoinFor,
  type MeetingAccess,
  type MeetingUser,
} from "@/lib/meetingAccess";
import { rateLimit } from "@/lib/rate-limit";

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
      path: `/meeting/${meetingId}`,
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
