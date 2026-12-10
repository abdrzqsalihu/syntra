import crypto from "crypto";

/**
 * Verifies Stream's X-Signature header: lowercase hex HMAC-SHA256 of the raw
 * request body, keyed with the Stream API secret. Pure function so it's
 * testable without a request or a database.
 */
export function verifyStreamSignature(rawBody: string, signature: string | null, secret: string): boolean {
  if (!signature) return false;
  const expected = crypto.createHmac("sha256", secret).update(rawBody).digest("hex");
  const a = Buffer.from(expected, "utf8");
  const b = Buffer.from(signature, "utf8");
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

/** Stream's call_cid is "{type}:{id}" -- this is the actual Stream call id. */
export function callIdFromCid(callCid: string): string {
  const parts = callCid.split(":");
  return parts.length > 1 ? parts[1] : callCid;
}
