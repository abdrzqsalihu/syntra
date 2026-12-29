import { auth } from "@clerk/nextjs/server";
import { NextResponse, type NextRequest } from "next/server";

import { assertExportAllowed, entitlementMessage } from "@/lib/billing/entitlements";
import { db } from "@/lib/db";
import { auditLog } from "@/lib/db/schema";
import { buildWorkspaceExport } from "@/lib/export";
import { rateLimit } from "@/lib/rate-limit";
import { requireWorkspaceRole, WorkspaceAccessError } from "@/lib/workspace-access";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** Workspace owner: ZIP of the workspace's meetings, notes, tasks, chat and attendance. Audited. */
export async function GET(_req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const { userId } = await auth();
  if (!userId) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  try {
    await requireWorkspaceRole(db, id, userId, "workspace.export");
    await assertExportAllowed({ type: "workspace", id });
  } catch (e) {
    if (e instanceof WorkspaceAccessError) return NextResponse.json({ error: "not found" }, { status: 404 });
    const msg = entitlementMessage(e);
    if (msg) return NextResponse.json({ error: msg }, { status: 402 });
    throw e;
  }
  if (!(await rateLimit(`export:${id}`, 5, 60 * 60 * 1000))) return NextResponse.json({ error: "Too many exports in the last hour. Try again later." }, { status: 429 });

  const { filename, zip } = await buildWorkspaceExport(id, userId);
  await db.insert(auditLog).values({ workspaceId: id, actorId: userId, action: "workspace.export", targetType: "workspace", targetId: id, metadata: { bytes: zip.byteLength } });
  return new NextResponse(Buffer.from(zip), {
    headers: {
      "Content-Type": "application/zip",
      "Content-Disposition": `attachment; filename="${filename}"`,
      "Cache-Control": "private, no-store",
    },
  });
}
