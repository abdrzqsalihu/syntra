import "server-only";
import { randomInt } from "crypto";
import { eq } from "drizzle-orm";

import { db } from "@/lib/db";
import { meetings } from "@/lib/db/schema";

/**
 * Short public meeting codes, Google Meet style: "abc-defg-hij".
 *
 * Ten letters from a 26-letter alphabet = 26^10 ≈ 1.4 × 10^14 codes, drawn
 * with crypto.randomInt, so codes are not guessable in practice. Uniqueness is
 * guaranteed by the unique index on meetings.code; an insert collision simply
 * retries with a new draw.
 *
 * A code is only an identifier. It never grants access: joining still goes
 * through Stream membership (lib/meetingAccess.ts) and the waiting room.
 * The Stream call id stays the internal key everywhere else (webhooks,
 * records, notes), so nothing downstream changes.
 */

const ALPHABET = "abcdefghijklmnopqrstuvwxyz";
export const MEETING_CODE_PATTERN = /^[a-z]{3}-[a-z]{4}-[a-z]{3}$/;

function draw(n: number) {
  let s = "";
  for (let i = 0; i < n; i++) s += ALPHABET[randomInt(ALPHABET.length)];
  return s;
}

export function generateMeetingCode(): string {
  return `${draw(3)}-${draw(4)}-${draw(3)}`;
}

export function isMeetingCode(value: string): boolean {
  return MEETING_CODE_PATTERN.test(value);
}

function isUniqueViolation(e: unknown) {
  return typeof e === "object" && e !== null && "code" in e && (e as { code?: string }).code === "23505";
}

/** Returns the meeting's code, assigning one (collision-safe) if it doesn't have one yet. */
export async function ensureMeetingCode(meetingId: string): Promise<string | null> {
  const [row] = await db.select({ code: meetings.code }).from(meetings).where(eq(meetings.id, meetingId));
  if (!row) return null;
  if (row.code) return row.code;

  for (let attempt = 0; attempt < 6; attempt++) {
    const code = generateMeetingCode();
    try {
      const [updated] = await db
        .update(meetings)
        .set({ code })
        .where(eq(meetings.id, meetingId))
        .returning({ code: meetings.code });
      return updated?.code ?? code;
    } catch (e) {
      if (isUniqueViolation(e)) continue;
      throw e;
    }
  }
  throw new Error("Could not allocate a unique meeting code");
}

/** Code → Stream call id. Null when no meeting has that code. */
export async function meetingIdForCode(code: string): Promise<string | null> {
  if (!isMeetingCode(code)) return null;
  const [row] = await db.select({ id: meetings.id }).from(meetings).where(eq(meetings.code, code));
  return row?.id ?? null;
}

/** Absolute short link for emails and notifications. */
export function absoluteMeetingLink(codeOrId: string): string {
  return `${(process.env.NEXT_PUBLIC_BASE_URL ?? "").replace(/\/+$/, "")}/meeting/${codeOrId}`;
}
