"use client";

import { Check, PlayCircle, Plus, RefreshCw, Users, Video } from "lucide-react";
import Link from "next/link";
import React, { useEffect, useState } from "react";

import { getMeetingDetail, reconcileRecordings, type MeetingDetail } from "@/actions/meeting-detail.actions";
import { createNote, listMeetingNotes } from "@/actions/notes.actions";
import { createTask, listMeetingTasks, updateTaskStatus } from "@/actions/tasks.actions";
import { listMembers } from "@/actions/workspace.actions";
import Loader from "@/components/Loader";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Input } from "@/components/ui/input";
import { useToast } from "@/hooks/use-toast";

type NoteRow = { id: string; type: "note" | "decision"; body: string; authorName: string; createdAt: Date };
type TaskRow = { id: string; title: string; status: "open" | "done"; assigneeName: string | null; dueAt: Date | null };
type MemberOption = { userId: string; name: string };

export default function MeetingDetailPage({
  params,
}: {
  params: Promise<{ id: string; meetingId: string }>;
}) {
  const { id: workspaceId, meetingId } = React.use(params);
  const { toast } = useToast();

  const [meeting, setMeeting] = useState<MeetingDetail>();
  const [notes, setNotes] = useState<NoteRow[]>([]);
  const [tasks, setTasks] = useState<TaskRow[]>([]);
  const [members, setMembers] = useState<MemberOption[]>([]);
  const [notFound, setNotFound] = useState(false);

  const [noteBody, setNoteBody] = useState("");
  const [noteIsDecision, setNoteIsDecision] = useState(false);
  const [taskTitle, setTaskTitle] = useState("");
  const [taskAssignee, setTaskAssignee] = useState("");
  const [busy, setBusy] = useState(false);
  const [checkingRecordings, setCheckingRecordings] = useState(false);

  const load = async () => {
    const [meetingRes, noteRes, taskRes, memberRes] = await Promise.all([
      getMeetingDetail(meetingId),
      listMeetingNotes(meetingId),
      listMeetingTasks(meetingId),
      listMembers(workspaceId),
    ]);
    if (!meetingRes.ok) {
      setNotFound(true);
      return;
    }
    setMeeting(meetingRes.data);
    if (noteRes.ok) setNotes(noteRes.data);
    if (taskRes.ok) setTasks(taskRes.data);
    if (memberRes.ok) setMembers(memberRes.data);
  };

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [meetingId]);

  const addNote = async () => {
    if (!noteBody.trim()) return;
    setBusy(true);
    try {
      const res = await createNote({ meetingId, body: noteBody.trim(), type: noteIsDecision ? "decision" : "note" });
      if (!res.ok) {
        toast({ title: "Could not add note" });
        return;
      }
      setNoteBody("");
      setNoteIsDecision(false);
      await load();
    } finally {
      setBusy(false);
    }
  };

  const addTask = async () => {
    if (!taskTitle.trim()) return;
    setBusy(true);
    try {
      const res = await createTask({ meetingId, title: taskTitle.trim(), assigneeId: taskAssignee || undefined });
      if (!res.ok) {
        toast({ title: "Could not add task" });
        return;
      }
      setTaskTitle("");
      setTaskAssignee("");
      await load();
    } finally {
      setBusy(false);
    }
  };

  const toggleTask = async (task: TaskRow) => {
    const res = await updateTaskStatus({ taskId: task.id, status: task.status === "done" ? "open" : "done" });
    if (!res.ok) {
      toast({ title: "Could not update task" });
      return;
    }
    await load();
  };

  const checkRecordings = async () => {
    setCheckingRecordings(true);
    try {
      const res = await reconcileRecordings(meetingId);
      if (!res.ok) {
        toast({ title: "Could not check for recordings" });
        return;
      }
      toast({ title: res.data.found > 0 ? `Found ${res.data.found} recording(s)` : "No recordings found yet" });
      await load();
    } finally {
      setCheckingRecordings(false);
    }
  };

  if (notFound) return <p className="text-center text-sm text-white/70">Meeting not found.</p>;
  if (!meeting) return <Loader />;

  const decisions = notes.filter((n) => n.type === "decision");
  const plainNotes = notes.filter((n) => n.type === "note");

  return (
    <section className="flex size-full flex-col gap-10 text-white">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-xl font-bold md:text-3xl">{meeting.title}</h1>
          <p className="mt-1 text-sm text-white/60">
            {meeting.scheduledAt ? new Date(meeting.scheduledAt).toLocaleString() : null}
            {meeting.endedAt ? " · Ended" : " · Not ended"}
          </p>
        </div>
        {!meeting.endedAt && (
          <Button asChild variant="accent">
            <Link href={`/meeting/${meeting.id}`}>
              <Video size={16} /> Join
            </Link>
          </Button>
        )}
      </div>

      {meeting.endedAt && (
        <div>
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-sm font-bold uppercase tracking-wider text-white/50">Recording</h2>
            <Button variant="quiet" size="sm" disabled={checkingRecordings} onClick={checkRecordings}>
              <RefreshCw size={14} className={checkingRecordings ? "animate-spin" : ""} /> Check for new recordings
            </Button>
          </div>
          {meeting.recordings.length === 0 ? (
            <p className="text-sm text-white/60">No recording yet -- a webhook can take a minute, or it may have been missed.</p>
          ) : (
            <div className="flex flex-col gap-2">
              {meeting.recordings.map((r) => (
                <div key={r.id} className="flex items-center justify-between rounded-lg border border-gray-900/80 px-4 py-3">
                  <span className="text-sm capitalize">{r.status}</span>
                  {r.url && (
                    <a href={r.url} target="_blank" rel="noopener noreferrer" className="flex items-center gap-1.5 text-sm text-dark-2">
                      <PlayCircle size={16} /> Play
                    </a>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      <div>
        <h2 className="mb-3 flex items-center gap-1.5 text-sm font-bold uppercase tracking-wider text-white/50">
          <Users size={14} /> Participants
        </h2>
        {meeting.participants.length === 0 ? (
          <p className="text-sm text-white/60">No participant activity recorded yet.</p>
        ) : (
          <div className="flex flex-wrap gap-2">
            {meeting.participants.map((p, i) => (
              <span key={i} className="rounded-full border border-gray-900/80 px-3 py-1 text-xs">
                {p.name} {p.role === "host" && <span className="text-white/50">(host)</span>}
              </span>
            ))}
          </div>
        )}
      </div>

      <div>
        <h2 className="mb-3 text-sm font-bold uppercase tracking-wider text-white/50">Decisions</h2>
        <div className="flex flex-col gap-2">
          {decisions.map((d) => (
            <div key={d.id} className="rounded-lg border border-dark-2/40 bg-dark-2/10 px-4 py-3">
              <p className="text-sm">{d.body}</p>
              <p className="mt-1 text-xs text-white/50">{d.authorName}</p>
            </div>
          ))}
          {decisions.length === 0 && <p className="text-sm text-white/60">No decisions recorded yet.</p>}
        </div>
      </div>

      <div>
        <h2 className="mb-3 text-sm font-bold uppercase tracking-wider text-white/50">Notes</h2>
        <div className="flex flex-col gap-2">
          {plainNotes.map((n) => (
            <div key={n.id} className="rounded-lg border border-gray-900/80 px-4 py-3">
              <p className="text-sm">{n.body}</p>
              <p className="mt-1 text-xs text-white/50">{n.authorName}</p>
            </div>
          ))}
          {plainNotes.length === 0 && <p className="text-sm text-white/60">No notes yet.</p>}
        </div>
        <div className="mt-3 flex flex-col gap-2">
          <Textarea
            placeholder="Add a note..."
            value={noteBody}
            onChange={(e) => setNoteBody(e.target.value)}
            className="border border-gray-900/80 bg-dark-3/80 focus-visible:ring-0 focus-visible:ring-offset-0"
          />
          <div className="flex items-center justify-between">
            <label className="flex items-center gap-2 text-sm text-white/70">
              <input type="checkbox" checked={noteIsDecision} onChange={(e) => setNoteIsDecision(e.target.checked)} />
              Mark as a decision
            </label>
            <Button variant="accent" size="sm" disabled={busy || !noteBody.trim()} onClick={addNote}>
              <Plus size={14} /> Add
            </Button>
          </div>
        </div>
      </div>

      <div>
        <h2 className="mb-3 text-sm font-bold uppercase tracking-wider text-white/50">Tasks</h2>
        <div className="flex flex-col gap-2">
          {tasks.map((t) => (
            <div key={t.id} className="flex items-center justify-between rounded-lg border border-gray-900/80 px-4 py-3">
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => toggleTask(t)}
                  aria-label={t.status === "done" ? "Mark as open" : "Mark as done"}
                  className={`flex size-6 shrink-0 items-center justify-center rounded-full border ${
                    t.status === "done" ? "border-dark-2 bg-dark-2" : "border-gray-700"
                  }`}
                >
                  {t.status === "done" && <Check size={14} />}
                </button>
                <span className={t.status === "done" ? "text-white/50 line-through" : ""}>{t.title}</span>
              </div>
              {t.assigneeName && <span className="text-xs text-white/60">{t.assigneeName}</span>}
            </div>
          ))}
          {tasks.length === 0 && <p className="text-sm text-white/60">No tasks yet.</p>}
        </div>
        <div className="mt-3 flex flex-col gap-2 sm:flex-row">
          <Input
            placeholder="Task title"
            value={taskTitle}
            onChange={(e) => setTaskTitle(e.target.value)}
            className="border border-gray-900/80 bg-dark-3/80 focus-visible:ring-0 focus-visible:ring-offset-0"
          />
          <select
            value={taskAssignee}
            onChange={(e) => setTaskAssignee(e.target.value)}
            className="rounded-md border border-gray-900/80 bg-dark-3/80 px-3 text-sm"
          >
            <option value="">Unassigned</option>
            {members.map((m) => (
              <option key={m.userId} value={m.userId}>
                {m.name}
              </option>
            ))}
          </select>
          <Button variant="accent" disabled={busy || !taskTitle.trim()} onClick={addTask}>
            <Plus size={14} /> Add task
          </Button>
        </div>
      </div>
    </section>
  );
}
