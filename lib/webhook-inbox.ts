import "server-only";
import { and, asc, eq, isNotNull, isNull, lt, sql } from "drizzle-orm";

import { db } from "@/lib/db";
import { processedWebhookEvents } from "@/lib/db/schema";

/**
 * One inbox for every incoming webhook (Stream now, Clerk next), so a
 * delivery is handled exactly once and a failure is retried, not lost.
 *
 *   claim      insert (source, id) with the payload. A redelivery of an id
 *              that already succeeded is a duplicate; one that is still
 *              being handled is "in flight".
 *   handle     run the handler. Handlers must be idempotent -- a retry after
 *              a partial failure re-runs the whole event.
 *   complete   processedAt set only after the handler returned.
 *   fail       lastError recorded and the claim released at once, so the
 *              provider's own redelivery (Stream retries for ~15s) or the
 *              scheduled retry can pick it up.
 *
 * A claim that was never completed or released (the function was killed
 * mid-handling) becomes reclaimable after STALE_MS.
 */

export type WebhookSource = "stream" | "clerk" | "paddle" | "bachs";
export type WebhookHandler = (event: Record<string, unknown>) => Promise<void>;
export type ReceiveOutcome = "processed" | "duplicate" | "in_flight" | "failed";

const STALE_MS = 60_000;
export const MAX_WEBHOOK_ATTEMPTS = 6;
const RELEASED = new Date(0);

async function claim(source: WebhookSource, id: string, eventType: string, payload: Record<string, unknown>) {
  const fresh = await db
    .insert(processedWebhookEvents)
    .values({ source, id, eventType, payload, attempts: 1, claimedAt: new Date() })
    .onConflictDoNothing()
    .returning({ id: processedWebhookEvents.id });
  if (fresh.length) return "claimed" as const;

  const reclaimed = await reclaim(source, id);
  if (reclaimed) return "claimed" as const;

  const [row] = await db
    .select({ processedAt: processedWebhookEvents.processedAt })
    .from(processedWebhookEvents)
    .where(and(eq(processedWebhookEvents.source, source), eq(processedWebhookEvents.id, id)));
  return row?.processedAt ? ("duplicate" as const) : ("in_flight" as const);
}

/** Atomically takes over an unprocessed event whose claim was released or went stale. */
async function reclaim(source: WebhookSource, id: string) {
  const rows = await db
    .update(processedWebhookEvents)
    .set({ claimedAt: new Date(), attempts: sql`${processedWebhookEvents.attempts} + 1` })
    .where(
      and(
        eq(processedWebhookEvents.source, source),
        eq(processedWebhookEvents.id, id),
        isNull(processedWebhookEvents.processedAt),
        lt(processedWebhookEvents.claimedAt, new Date(Date.now() - STALE_MS))
      )
    )
    .returning({ id: processedWebhookEvents.id });
  return rows.length > 0;
}

async function run(source: WebhookSource, id: string, event: Record<string, unknown>, handler: WebhookHandler): Promise<ReceiveOutcome> {
  const key = and(eq(processedWebhookEvents.source, source), eq(processedWebhookEvents.id, id));
  try {
    await handler(event);
    await db.update(processedWebhookEvents).set({ processedAt: new Date(), lastError: null }).where(key);
    return "processed";
  } catch (e) {
    const message = e instanceof Error ? `${e.name}: ${e.message}` : String(e);
    console.error(`${source} webhook handling failed`, id, event.type, e);
    await db
      .update(processedWebhookEvents)
      .set({ lastError: message.slice(0, 1000), claimedAt: RELEASED })
      .where(key)
      .catch((err) => console.error("could not record webhook failure", id, err));
    return "failed";
  }
}

/** Entry point for a webhook route, after its signature check passed. */
export async function receiveWebhook(
  source: WebhookSource,
  id: string,
  event: Record<string, unknown>,
  handler: WebhookHandler
): Promise<ReceiveOutcome> {
  const claimed = await claim(source, id, String(event.type ?? event.event_type ?? "unknown"), event);
  if (claimed !== "claimed") return claimed;
  return run(source, id, event, handler);
}

/** HTTP status for an outcome: non-2xx makes the provider redeliver. */
export function statusFor(outcome: ReceiveOutcome): number {
  if (outcome === "failed") return 500;
  if (outcome === "in_flight") return 409;
  return 200;
}

/**
 * Scheduled retry for events whose delivery attempts all failed. Stops after
 * MAX_WEBHOOK_ATTEMPTS; those stay visible (lastError) for an administrator.
 */
export async function retryFailedWebhooks(handlers: Partial<Record<WebhookSource, WebhookHandler>>): Promise<{ retried: number; succeeded: number }> {
  const pending = await db
    .select({ source: processedWebhookEvents.source, id: processedWebhookEvents.id, payload: processedWebhookEvents.payload })
    .from(processedWebhookEvents)
    .where(
      and(
        isNull(processedWebhookEvents.processedAt),
        isNotNull(processedWebhookEvents.payload),
        lt(processedWebhookEvents.claimedAt, new Date(Date.now() - STALE_MS)),
        lt(processedWebhookEvents.attempts, MAX_WEBHOOK_ATTEMPTS)
      )
    )
    .orderBy(asc(processedWebhookEvents.receivedAt))
    .limit(25);

  let retried = 0;
  let succeeded = 0;
  for (const row of pending) {
    const handler = handlers[row.source];
    if (!handler || !row.payload) continue;
    if (!(await reclaim(row.source, row.id))) continue; // someone else took it
    retried++;
    if ((await run(row.source, row.id, row.payload, handler)) === "processed") succeeded++;
  }
  return { retried, succeeded };
}
