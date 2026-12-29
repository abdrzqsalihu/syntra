import { auth } from "@clerk/nextjs/server";
import { randomBytes } from "crypto";
import { NextResponse, type NextRequest } from "next/server";

import { assertCalendarAllowed, entitlementMessage } from "@/lib/billing/entitlements";
import { authorizeUrl, providerConfigured, type CalendarProvider } from "@/lib/calendar/providers";
import { signToken } from "@/lib/crypto-box";

export const dynamic = "force-dynamic";

/** Starts the OAuth consent flow. State is signed and bound to the signed-in user. */
export async function GET(req: NextRequest, ctx: { params: Promise<{ provider: string }> }) {
  const { provider } = await ctx.params;
  const back = new URL("/settings", req.nextUrl.origin);
  back.hash = "calendar";
  const { userId } = await auth();
  if (!userId) return NextResponse.redirect(new URL("/sign-in", req.nextUrl.origin));
  if (provider !== "google" && provider !== "microsoft") return NextResponse.json({ error: "Unknown provider" }, { status: 404 });
  if (!providerConfigured(provider)) {
    back.searchParams.set("calendar", "unavailable");
    return NextResponse.redirect(back);
  }
  try {
    await assertCalendarAllowed(userId);
  } catch (e) {
    back.searchParams.set("calendar", entitlementMessage(e) ? "upgrade" : "error");
    return NextResponse.redirect(back);
  }
  const state = signToken({ u: userId, p: provider, n: randomBytes(8).toString("hex") }, 10 * 60_000);
  return NextResponse.redirect(authorizeUrl(provider as CalendarProvider, state));
}
