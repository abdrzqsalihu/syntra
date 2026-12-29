import { auth } from "@clerk/nextjs/server";
import { NextResponse, type NextRequest } from "next/server";

import { saveConnection } from "@/lib/calendar/connections";
import { exchangeCode, type CalendarProvider } from "@/lib/calendar/providers";
import { verifyToken } from "@/lib/crypto-box";
import { reportError } from "@/lib/monitoring";

export const dynamic = "force-dynamic";

/**
 * OAuth redirect target. The state must be ours, unexpired, for this
 * provider, and issued to the same signed-in user (stops a forged callback
 * from attaching someone else's calendar to this account).
 */
export async function GET(req: NextRequest, ctx: { params: Promise<{ provider: string }> }) {
  const { provider } = await ctx.params;
  const back = new URL("/settings", req.nextUrl.origin);
  back.hash = "calendar";
  const fail = (reason: string) => {
    back.searchParams.set("calendar", reason);
    return NextResponse.redirect(back);
  };

  const { userId } = await auth();
  if (!userId) return NextResponse.redirect(new URL("/sign-in", req.nextUrl.origin));
  const state = verifyToken<{ u: string; p: string }>(req.nextUrl.searchParams.get("state"));
  if (!state || state.u !== userId || state.p !== provider) return fail("error");
  if (req.nextUrl.searchParams.get("error")) return fail("declined");
  const code = req.nextUrl.searchParams.get("code");
  if (!code) return fail("error");

  try {
    const tokens = await exchangeCode(provider as CalendarProvider, code);
    await saveConnection(userId, provider as CalendarProvider, tokens);
  } catch (e) {
    await reportError(e, { source: "server", path: "/api/calendar/callback", extra: { provider } });
    return fail("error");
  }
  return fail("connected");
}
