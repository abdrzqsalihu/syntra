import "server-only";

/**
 * A plain in-process sliding-window limiter. Fine for a single instance,
 * which is this project's actual current scale; a multi-instance deployment
 * would need a shared store (e.g. Upstash Ratelimit) instead -- not added
 * here, since that's a new paid dependency not yet justified by real traffic
 * (Technical Specification §Security: "nothing further is justified until
 * real abuse is observed").
 */
const buckets = new Map<string, { count: number; resetAt: number }>();

export function rateLimit(key: string, limit: number, windowMs: number): boolean {
  const now = Date.now();
  const bucket = buckets.get(key);
  if (!bucket || now > bucket.resetAt) {
    buckets.set(key, { count: 1, resetAt: now + windowMs });
    return true;
  }
  if (bucket.count >= limit) return false;
  bucket.count += 1;
  return true;
}
