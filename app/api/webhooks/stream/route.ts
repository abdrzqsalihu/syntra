import "server-only";
import { NextRequest, NextResponse } from "next/server";

import { handleStreamEvent } from "@/lib/stream-events";
import { verifyStreamSignature } from "@/lib/stream-webhook";
import { receiveWebhook, statusFor } from "@/lib/webhook-inbox";

/**
 * Stream's webhook. Signature first, then the shared inbox
 * (lib/webhook-inbox.ts): a duplicate delivery is a no-op, a failure returns
 * 500 so Stream redelivers, and anything still failing is retried by the
 * scheduled job. The handling itself lives in lib/stream-events.ts.
 */
export async function POST(req: NextRequest) {
  const rawBody = await req.text();
  const secret = process.env.STREAM_SECRET_KEY;
  if (!secret) throw new Error("STREAM_SECRET_KEY is not configured");

  if (!verifyStreamSignature(rawBody, req.headers.get("x-signature"), secret)) {
    return NextResponse.json({ error: "invalid signature" }, { status: 401 });
  }

  const webhookId = req.headers.get("x-webhook-id");
  if (!webhookId) return NextResponse.json({ error: "missing X-Webhook-Id" }, { status: 400 });

  let event: Record<string, unknown>;
  try {
    event = JSON.parse(rawBody);
  } catch {
    return NextResponse.json({ error: "invalid body" }, { status: 400 });
  }

  const outcome = await receiveWebhook("stream", webhookId, event, handleStreamEvent);
  return NextResponse.json({ ok: outcome !== "failed", outcome, deduped: outcome === "duplicate" }, { status: statusFor(outcome) });
}
