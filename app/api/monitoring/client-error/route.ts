import { NextResponse } from "next/server";
import { z } from "zod";

import { reportError } from "@/lib/monitoring";
import { clientIp, rateLimit } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

const report = z.object({
  message: z.string().max(2000),
  digest: z.string().max(200).optional(),
  path: z.string().max(500).optional(),
  stack: z.string().max(8000).optional(),
});

/**
 * Errors caught by the app's error boundaries in the browser. Public (an
 * error can happen signed out), so it is size-capped, validated and rate
 * limited per visitor, and only ever writes to the error log.
 */
export async function POST(req: Request) {
  const raw = await req.text();
  if (raw.length > 12_000) return new NextResponse(null, { status: 413 });
  if (!(await rateLimit(`client-error:${await clientIp()}`, 20, 60_000))) return new NextResponse(null, { status: 429 });

  let body: unknown;
  try {
    body = JSON.parse(raw);
  } catch {
    return new NextResponse(null, { status: 400 });
  }
  const parsed = report.safeParse(body);
  if (!parsed.success) return new NextResponse(null, { status: 400 });

  const { message, digest, path, stack } = parsed.data;
  const error = Object.assign(new Error(message), { stack });
  await reportError(error, { source: "client", path: path?.split("?")[0], digest });
  return new NextResponse(null, { status: 204 });
}
