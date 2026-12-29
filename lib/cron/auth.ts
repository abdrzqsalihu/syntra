import { timingSafeEqual } from "crypto";

/** Constant-time check of "Authorization: Bearer <CRON_SECRET>". No secret (or one under 16 characters) = nothing is accepted. */
export function cronAuthorized(header: string | null): boolean {
  const secret = process.env.CRON_SECRET;
  if (!secret || secret.length < 16 || !header) return false;
  const a = Buffer.from(header);
  const b = Buffer.from(`Bearer ${secret}`);
  return a.length === b.length && timingSafeEqual(a, b);
}
