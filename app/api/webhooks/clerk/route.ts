import "server-only";
import { verifyWebhook } from "@clerk/nextjs/webhooks";
import { NextRequest, NextResponse } from "next/server";

import { handleClerkEvent } from "@/lib/clerk-events";
import { receiveWebhook, statusFor } from "@/lib/webhook-inbox";

/**
 * Clerk's webhook (Svix-signed; CLERK_WEBHOOK_SIGNING_SECRET). Verified,
 * then routed through the shared inbox keyed on the svix-id header.
 */
export async function POST(req: NextRequest) {
  if (!process.env.CLERK_WEBHOOK_SIGNING_SECRET) return NextResponse.json({ error: "not configured" }, { status: 503 });
  let evt;
  try {
    evt = await verifyWebhook(req);
  } catch {
    return NextResponse.json({ error: "invalid signature" }, { status: 401 });
  }
  const id = req.headers.get("svix-id");
  if (!id) return NextResponse.json({ error: "missing svix-id" }, { status: 400 });
  const outcome = await receiveWebhook("clerk", id, evt as unknown as Record<string, unknown>, handleClerkEvent);
  return NextResponse.json({ ok: outcome !== "failed", outcome }, { status: statusFor(outcome) });
}
