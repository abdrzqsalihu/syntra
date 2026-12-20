import type { Metadata } from "next";

import { listMyMeetings } from "@/actions/library.actions";
import { listMyWorkspaces } from "@/actions/workspace.actions";
import WorkspaceShelf from "@/components/workspace/WorkspaceShelf";

export const metadata: Metadata = { title: "Workspaces" };

export default async function WorkspacesPage({ searchParams }: { searchParams: Promise<{ new?: string }> }) {
  const sp = await searchParams;
  const [ws, meetings] = await Promise.all([listMyWorkspaces(), listMyMeetings()]);
  const counts: Record<string, number> = {};
  if (meetings.ok) for (const m of meetings.data) if (m.workspaceId) counts[m.workspaceId] = (counts[m.workspaceId] ?? 0) + 1;
  return <WorkspaceShelf workspaces={ws.ok ? ws.data : []} counts={counts} openNew={sp.new === "1"} />;
}
