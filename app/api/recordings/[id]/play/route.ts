import { auth } from "@clerk/nextjs/server";
import { NextResponse } from "next/server";

import { freshRecordingUrl } from "@/lib/recording-access";

export const dynamic = "force-dynamic";

/**
 * Plays one recording: checks the signed-in viewer can open its meeting,
 * then redirects to a current Stream URL. Used directly as a <video> src, so
 * the browser follows the redirect with no extra client code. `?part=2` is
 * the second file of a take Stream split.
 */
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { userId } = await auth();
  if (!userId) return NextResponse.json({ error: "not_found" }, { status: 404 });

  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) return NextResponse.json({ error: "not_found" }, { status: 404 });

  try {
    const part = Number(new URL(req.url).searchParams.get("part") ?? 1);
    const url = Number.isInteger(part) && part > 0 ? await freshRecordingUrl(userId, id, part) : null;
    if (!url) return NextResponse.json({ error: "not_found" }, { status: 404 });
    const res = NextResponse.redirect(url, 302);
    // Per viewer, short-lived: thumbnails don't re-ask Stream on every render.
    res.headers.set("Cache-Control", "private, max-age=300");
    return res;
  } catch (e) {
    console.error("recording playback lookup failed", id, e);
    return NextResponse.json({ error: "unavailable" }, { status: 502 });
  }
}
