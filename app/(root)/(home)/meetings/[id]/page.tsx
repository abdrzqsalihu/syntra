import { currentUser } from "@clerk/nextjs/server";
import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";

import { listMessages } from "@/actions/chat.actions";
import { getMeetingDetail } from "@/actions/meeting-detail.actions";
import { getNotesState } from "@/actions/notes.actions";
import { listMeetingTasks } from "@/actions/tasks.actions";
import { listMembers } from "@/actions/workspace.actions";
import MeetingRecord from "@/components/record/MeetingRecord";

export const metadata: Metadata = { title: "Record" };

/** The canonical record for any meeting, personal or workspace. Access is checked by getMeetingDetail. */
export default async function MeetingRecordPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const me = await currentUser();
  if (!me) redirect("/sign-in");

  const detail = await getMeetingDetail(id);
  if (!detail.ok) notFound();
  const meeting = detail.data;

  // Chat is read only after the access check above has passed.
  const [notes, tasks, members, chat] = await Promise.all([
    getNotesState(id),
    listMeetingTasks(id),
    meeting.workspaceId ? listMembers(meeting.workspaceId) : Promise.resolve(null),
    listMessages(id).catch(() => []),
  ]);

  return (
    <MeetingRecord
      key={id}
      meId={me.id}
      initial={{
        meeting,
        notes: notes.ok ? notes.data.notes ?? [] : [],
        notesState: notes.ok ? notes.data : null,
        tasks: tasks.ok ? tasks.data : [],
        members: members && members.ok ? members.data.map((m) => ({ userId: m.userId, name: m.name })) : [],
        chat: [...chat].sort((a, b) => +new Date(a.createdAt) - +new Date(b.createdAt)),
      }}
    />
  );
}
