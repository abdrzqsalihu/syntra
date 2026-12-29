import { auth } from "@clerk/nextjs/server";
import { and, eq } from "drizzle-orm";
import { NextResponse, type NextRequest } from "next/server";

import { savePushSubscription } from "@/actions/push.actions";
import { db } from "@/lib/db";
import { pushSubscriptions } from "@/lib/db/schema";

export const dynamic = "force-dynamic";

/** Called by the service worker when the browser rotates a push subscription. Requires the Clerk session cookie. */
export async function POST(req: NextRequest) {
  const { userId } = await auth();
  if (!userId) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const body = (await req.json().catch(() => null)) as { old?: string; subscription?: unknown } | null;
  if (!body?.subscription) return NextResponse.json({ error: "invalid" }, { status: 400 });
  try {
    await savePushSubscription(body.subscription);
  } catch {
    return NextResponse.json({ error: "invalid" }, { status: 400 });
  }
  const fresh = (body.subscription as { endpoint?: string }).endpoint;
  if (typeof body.old === "string" && body.old !== fresh) {
    await db.delete(pushSubscriptions).where(and(eq(pushSubscriptions.userId, userId), eq(pushSubscriptions.endpoint, body.old)));
  }
  return NextResponse.json({ ok: true });
}
