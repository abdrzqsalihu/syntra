import type { Metadata } from "next";

import { listMyMeetings } from "@/actions/library.actions";
import { getWorkspace, getWorkspaceActivity, listMembers } from "@/actions/workspace.actions";
import WorkspaceOverview from "@/components/workspace/WorkspaceOverview";

export const metadata: Metadata = { title: "Workspace" };

export default async function WorkspaceOverviewPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const [ws, activity, members, meetings] = await Promise.all([getWorkspace(id), getWorkspaceActivity(id), listMembers(id), listMyMeetings()]);

  return (
    <WorkspaceOverview
      id={id}
      name={ws.ok ? ws.data.name : ""}
      activity={activity.ok ? activity.data : []}
      memberCount={members.ok ? members.data.length : 0}
      members={members.ok ? members.data.slice(0, 8).map((m) => ({ name: m.name, image: m.imageUrl })) : []}
      meetings={meetings.ok ? meetings.data.filter((m) => m.workspaceId === id) : []}
    />
  );
}
