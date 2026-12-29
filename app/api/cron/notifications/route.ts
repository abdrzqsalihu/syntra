import "server-only";
import { NextRequest, NextResponse } from "next/server";

import { cronAuthorized, JOB_GROUPS, runGroup } from "@/lib/cron/jobs";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * The original single endpoint, kept so existing callers keep working
 * (Vercel's daily cron in vercel.json, the GitHub Actions workflow). Runs
 * every group in turn under the same leases and budget as /api/cron/<group>,
 * so calling both is safe: a group that's already running is skipped.
 */
async function handle(req: NextRequest) {
  if (!cronAuthorized(req.headers.get("authorization"))) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const runs = [];
  const started = Date.now();
  for (const job of JOB_GROUPS) runs.push(await runGroup(job, Math.max(1000, 50_000 - (Date.now() - started))));
  return NextResponse.json({ ok: runs.every((r) => r.ok), runs }, { headers: { "Cache-Control": "no-store" } });
}

export const GET = handle;
export const POST = handle;
