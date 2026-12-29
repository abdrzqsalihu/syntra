import "server-only";
import { NextRequest, NextResponse } from "next/server";

import { verifyWebhook } from "@/lib/billing/bachs";
import { handleBachsEvent } from "@/lib/billing/bachs-events";
import { receiveWebhook, statusFor } from "@/lib/webhook-inbox";

export const dynamic = "force-dynamic";

/**
 * Bachs webhooks. The signature (X-Bachs-Signature-V2: HMAC-SHA256 of
 * "<timestamp>.<raw body>" with the endpoint's whsec_ secret, 5-minute
 * tolerance) is checked on the raw body first; then the shared inbox keyed
 * on the event id: a redelivery is a no-op, a failure returns 500 so Bachs
 * retries (about 1, 5, 15 and 60 minutes later), and the scheduled job
 * retries anything still left.
 */
export async function POST(req: NextRequest) {
  const secret = process.env.BACHS_WEBHOOK_SECRET;
  if (!secret) return NextResponse.json({ error: "billing not configured" }, { status: 503 });
  const rawBody = await req.text();
  let event: Record<string, unknown>;
  try {
    event = verifyWebhook(rawBody, req.headers, secret) as unknown as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: "invalid signature" }, { status: 401 });
  }
  const id = typeof event.id === "string" ? event.id : null;
  if (!id) return NextResponse.json({ error: "missing event id" }, { status: 400 });
  const outcome = await receiveWebhook("bachs", id, event, handleBachsEvent);
  // Bachs retries only 5xx, 408 and 429, so "still being handled" answers 503 rather than 409.
  return NextResponse.json({ ok: outcome !== "failed", outcome }, { status: outcome === "in_flight" ? 503 : statusFor(outcome) });
}
