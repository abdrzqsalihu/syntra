import { currentUser } from "@clerk/nextjs/server";
import type { Metadata } from "next";

import { getWorkspace, listMembers, listPendingInvitations } from "@/actions/workspace.actions";
import WorkspaceMembers from "@/components/workspace/WorkspaceMembers";

export const metadata: Metadata = { title: "Members" };

export default async function MembersPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const [me, ws, members, invites] = await Promise.all([currentUser(), getWorkspace(id), listMembers(id), listPendingInvitations(id)]);
  return (
    <WorkspaceMembers
      id={id}
      meId={me?.id ?? ""}
      myRole={ws.ok ? ws.data.role : "member"}
      initialMembers={members.ok ? members.data : []}
      initialInvites={invites.ok ? invites.data : []}
    />
  );
}
