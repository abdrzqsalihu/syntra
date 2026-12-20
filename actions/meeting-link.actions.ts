"use server";

import { eq } from "drizzle-orm";
import { headers } from "next/headers";

import { db } from "@/lib/db";
import { meetings } from "@/lib/db/schema";
import { ensureMeetingCode, isMeetingCode, meetingIdForCode } from "@/lib/meeting-code";
import { rateLimit } from "@/lib/rate-limit";

export type ResolvedMeeting = { id: string; code: string | null; isPersonal: boolean };

/**
 * Resolves the segment after /meeting/ to the meeting's internal (Stream call)
 * id. Accepts the short code, or a legacy id from links shared before codes
 * existed -- those resolve too and come back with a code so the page can
 * replace the URL with the short form.
 *
 * Public on purpose (guests open these links signed out). It reveals nothing
 * a link-holder couldn't already reach: access is still decided by Stream
 * membership and the waiting room. Rate-limited per client so codes can't be
 * enumerated quickly.
 */
export async function resolveMeeting(param: string): Promise<ResolvedMeeting | null> {
  const h = await headers();
  const ip = (h.get("x-forwarded-for") ?? "").split(",")[0].trim() || h.get("x-real-ip") || "local";
  if (!rateLimit(`resolve-meeting:${ip}`, 120, 60_000)) return null;

  const value = decodeURIComponent(param).trim().toLowerCase();

  if (isMeetingCode(value)) {
    const id = await meetingIdForCode(value);
    if (!id) return null;
    const [row] = await db.select({ isPersonalRoom: meetings.isPersonalRoom }).from(meetings).where(eq(meetings.id, id));
    return { id, code: value, isPersonal: !!row?.isPersonalRoom };
  }

  // Legacy link: the raw call id (a UUID, or a Clerk user id for personal rooms).
  const raw = decodeURIComponent(param).trim();
  if (!/^[\w-]{6,80}$/.test(raw)) return null;
  const [row] = await db.select({ id: meetings.id, isPersonalRoom: meetings.isPersonalRoom }).from(meetings).where(eq(meetings.id, raw));
  if (!row) return { id: raw, code: null, isPersonal: false }; // a call that predates the Postgres mirror -- Stream decides
  const code = await ensureMeetingCode(row.id);
  return { id: row.id, code, isPersonal: row.isPersonalRoom };
}
