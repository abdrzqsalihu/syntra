import "server-only";
import crypto from "crypto";

/**
 * Signs and verifies the cookie that identifies an account-free guest across
 * requests, scoped to exactly one meeting. Reuses STREAM_SECRET_KEY rather
 * than adding a new secret -- it's already a private server-only value.
 */

const TTL_MS = 24 * 60 * 60 * 1000; // 24h, per the Technical Specification

function secret(): string {
  const s = process.env.STREAM_SECRET_KEY;
  if (!s) throw new Error("STREAM_SECRET_KEY is not configured");
  return s;
}

function sign(data: string): string {
  return crypto.createHmac("sha256", secret()).update(data).digest("base64url");
}

export function createGuestToken(guestId: string, meetingId: string): string {
  const payload = JSON.stringify({ guestId, meetingId, exp: Date.now() + TTL_MS });
  const encoded = Buffer.from(payload).toString("base64url");
  return `${encoded}.${sign(encoded)}`;
}

/** Returns the guest id only if the token is validly signed, unexpired, and scoped to this meeting. */
export function verifyGuestToken(token: string, meetingId: string): { guestId: string } | null {
  const [encoded, signature] = token.split(".");
  if (!encoded || !signature) return null;

  const expected = sign(encoded);
  const a = Buffer.from(signature);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;

  let payload: { guestId: string; meetingId: string; exp: number };
  try {
    payload = JSON.parse(Buffer.from(encoded, "base64url").toString());
  } catch {
    return null;
  }

  if (payload.meetingId !== meetingId) return null;
  if (Date.now() > payload.exp) return null;
  return { guestId: payload.guestId };
}

export const GUEST_COOKIE_MAX_AGE_S = Math.floor(TTL_MS / 1000);
export const guestCookieName = (meetingId: string) => `syntra_guest_${meetingId}`;
