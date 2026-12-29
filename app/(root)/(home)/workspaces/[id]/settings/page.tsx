import type { Metadata } from "next";
import { Suspense } from "react";

import { getWorkspace, listAuditLog } from "@/actions/workspace.actions";
import WorkspaceSettings from "@/components/workspace/WorkspaceSettings";

export const metadata: Metadata = { title: "Workspace settings" };

export default async function WorkspaceSettingsPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const ws = await getWorkspace(id);
  const role = ws.ok ? ws.data.role : "member";
  const audit = role === "owner" || role === "admin" ? await listAuditLog(id) : null;
  // Suspense: the billing panel reads ?upgrade= links from the pricing page.
  return (
    <Suspense>
      <WorkspaceSettings id={id} name={ws.ok ? ws.data.name : ""} role={role} audit={audit && audit.ok ? audit.data : []} />
    </Suspense>
  );
}
