import { auth } from "@clerk/nextjs/server";
import { NextResponse } from "next/server";

import { assertExportAllowed, entitlementMessage } from "@/lib/billing/entitlements";
import { buildPersonalExport } from "@/lib/export";
import { rateLimit } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** The signed-in user's personal meetings and their notes, tasks, chat and attendance, as a ZIP. */
export async function GET() {
  const { userId } = await auth();
  if (!userId) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  try {
    await assertExportAllowed({ type: "user", id: userId });
  } catch (e) {
    const msg = entitlementMessage(e);
    if (msg) return NextResponse.json({ error: msg }, { status: 402 });
    throw e;
  }
  if (!(await rateLimit(`export:${userId}`, 5, 60 * 60 * 1000))) return NextResponse.json({ error: "Too many exports in the last hour. Try again later." }, { status: 429 });
  const { filename, zip } = await buildPersonalExport(userId);
  return new NextResponse(Buffer.from(zip), {
    headers: { "Content-Type": "application/zip", "Content-Disposition": `attachment; filename="${filename}"`, "Cache-Control": "private, no-store" },
  });
}
