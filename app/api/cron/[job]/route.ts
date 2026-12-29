import "server-only";
import { NextRequest, NextResponse } from "next/server";

import { cronAuthorized, isJobGroup, runGroup } from "@/lib/cron/jobs";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * /api/cron/frequent | hourly | daily, for the external scheduler
 * (docs/launch.md, "Scheduled jobs"). 401 without the bearer secret, 404 for
 * an unknown group. Once authenticated it always answers 200 with the run's
 * outcome in the body (ok, errors, deferred): a failing step is reported to
 * monitoring and shown on /admin, and the scheduler keeps calling, so one
 * broken step never gets the whole schedule auto-disabled.
 */
async function handle(req: NextRequest, ctx: { params: Promise<{ job: string }> }) {
  if (!cronAuthorized(req.headers.get("authorization"))) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const { job } = await ctx.params;
  if (!isJobGroup(job)) return NextResponse.json({ error: "unknown job" }, { status: 404 });
  return NextResponse.json(await runGroup(job), { headers: { "Cache-Control": "no-store" } });
}

export const GET = handle;
export const POST = handle;
