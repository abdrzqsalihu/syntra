import { NextResponse } from "next/server";
import { sql } from "drizzle-orm";

import { db } from "@/lib/db";

/** Deployment platforms hit this to confirm the app and its database are both up. */
export async function GET() {
  try {
    await db.execute(sql`select 1`);
    return NextResponse.json({ status: "ok", database: "reachable" });
  } catch (e) {
    console.error("Health check: database unreachable", e);
    return NextResponse.json({ status: "degraded", database: "unreachable" }, { status: 503 });
  }
}
