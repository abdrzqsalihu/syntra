import "server-only";
import { lt, sql } from "drizzle-orm";
import { headers } from "next/headers";

import { db } from "@/lib/db";
import { rateLimits } from "@/lib/db/schema";

/**
 * Fixed-window rate limiting shared by every serverless instance: the counter
 * lives in Postgres (rate_limits), incremented by one atomic upsert, so a
 * request on any instance sees the same count. The previous in-process Map
 * reset on every cold start and was per instance, so on Vercel it barely
 * limited anything.
 *
 * Fails open: if the database can't be reached the request is allowed (and
 * logged) -- a limiter outage must not take sign-in, joining or invites down
 * with it. Every caller still has its own authorization; this is abuse
 * damping, not access control.
 */
export async function rateLimit(key: string, limit: number, windowMs: number): Promise<boolean> {
  try {
    const resetAt = new Date(Date.now() + windowMs);
    const [row] = await db
      .insert(rateLimits)
      .values({ key, count: 1, resetAt })
      .onConflictDoUpdate({
        target: rateLimits.key,
        set: {
          // A window that has run out starts again at 1; otherwise count up.
          count: sql`CASE WHEN ${rateLimits.resetAt} <= now() THEN 1 ELSE ${rateLimits.count} + 1 END`,
          resetAt: sql`CASE WHEN ${rateLimits.resetAt} <= now() THEN excluded.reset_at ELSE ${rateLimits.resetAt} END`,
        },
      })
      .returning({ count: rateLimits.count });
    return (row?.count ?? 1) <= limit;
  } catch (e) {
    console.error("rate limit check failed; allowing request", key, e);
    return true;
  }
}

/** The caller's IP as Vercel reports it (first x-forwarded-for hop). */
export async function clientIp(): Promise<string> {
  const h = await headers();
  return (h.get("x-forwarded-for") ?? "").split(",")[0].trim() || h.get("x-real-ip") || "unknown";
}

/** Drops windows that ended more than an hour ago. Called from the scheduled job. */
export async function sweepRateLimits(): Promise<{ removed: number }> {
  const rows = await db
    .delete(rateLimits)
    .where(lt(rateLimits.resetAt, new Date(Date.now() - 60 * 60 * 1000)))
    .returning({ key: rateLimits.key });
  return { removed: rows.length };
}
