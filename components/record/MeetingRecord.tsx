"use client";

import {
  ArrowLeft,
  ArrowRight,
  CalendarDays,
  CheckCircle2,
  Clapperboard,
  Clock3,
  Copy,
  Gavel,
  ListTodo,
  Lock,
  MessageSquare,
  MoreHorizontal,
  NotebookPen,
  RefreshCw,
  Trash2,
  Users,
  X,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { listMessages, markMeetingChatRead } from "@/actions/chat.actions";
import { cancelMeeting } from "@/actions/meeting.actions";
import { getMeetingDetail, reconcileRecordings, type MeetingDetail } from "@/actions/meeting-detail.actions";
import { createNote, deleteNote, getNotesState, setNotesVisibility, type NotesState } from "@/actions/notes.actions";

import NotesAccess from "./NotesAccess";
import RescheduleDialog from "./RescheduleDialog";
import { createTask, deleteTask, listMeetingTasks, updateTaskStatus } from "@/actions/tasks.actions";
import { LinkPreviews, MessageText } from "@/components/chat/MessageText";
import PageSkeleton from "@/components/paper/PageSkeleton";
import { WorkspaceGlyph } from "@/components/ui/bits";
import { Avatar, Empty, Panel, PanelHeader, Pill } from "@/components/ui/bits";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import RollingDigits from "@/components/ui/RollingDigits";
import { Hint } from "@/components/ui/tooltip";
import { useToast } from "@/hooks/use-toast";
import { usePolling } from "@/hooks/usePolling";
import { clock, dayDiff, longDate, meetingUrl, relative, shortDate, span, timecode, toDateInput, until } from "@/lib/format";
import { deriveMeetingStatus, isMeetingJoinable, type MeetingStatus } from "@/lib/meeting-status";
import { dur, ease, enterRow, exitRow, gsap, prefersReducedMotion, pulse, useEntrance } from "@/lib/motion";
import { useNow } from "@/lib/useNow";
import { cn } from "@/lib/utils";

import Composer from "./Composer";
import RecordingWindow from "./RecordingWindow";

export type NoteRow = { id: string; type: "note" | "decision"; body: string; authorName: string; authorId: string; createdAt: Date };
export type TaskRow = { id: string; title: string; status: "open" | "done"; assigneeName: string | null; dueAt: Date | null; authorId: string };
export type MemberOption = { userId: string; name: string };
export type ChatRow = { id: string; authorName: string; body: string; createdAt: Date };

type Tab = "decisions" | "notes" | "tasks";
const UNASSIGNED = "__none";
const two = (n: number) => String(n).padStart(2, "0");

function statusPill(s: MeetingStatus) {
  if (s === "live")
    return (
      <Pill tone="live">
        <span className="h-1.5 w-1.5 animate-pulse-live rounded-full bg-danger" /> Live
      </Pill>
    );
  if (s === "scheduled") return <Pill tone="signal">Scheduled</Pill>;
  if (s === "cancelled") return <Pill tone="muted">Cancelled</Pill>;
  return <Pill tone="ok">Ended</Pill>;
}

function RemoveButton({ onConfirm, label }: { onConfirm: () => Promise<void> | void; label: string }) {
  const [asking, setAsking] = useState(false);
  if (!asking)
    return (
      <button
        onClick={() => setAsking(true)}
        className="grid h-7 w-7 shrink-0 place-items-center rounded-full text-content-3 opacity-0 transition-all hover:bg-danger/10 hover:text-danger focus-visible:opacity-100 group-hover/row:opacity-100"
        aria-label={`Remove ${label}`}
      >
        <Trash2 className="h-3.5 w-3.5" />
      </button>
    );
  return (
    <span className="flex shrink-0 items-center gap-1">
      <button onClick={() => onConfirm()} className="h-7 rounded-full bg-danger px-2.5 text-[11.5px] font-bold text-white">
        Remove
      </button>
      <button onClick={() => setAsking(false)} className="grid h-7 w-7 place-items-center rounded-full text-content-3 hover:text-content" aria-label="Keep">
        <X className="h-3.5 w-3.5" />
      </button>
    </span>
  );
}

/**
 * The meeting record, laid out like the room itself: the film (or the
 * countdown, before it starts) as the hero, the written record under it in
 * segmented tabs, and the people and the conversation down the right.
 */
export default function MeetingRecord({
  initial,
  meId,
}: {
  initial: { meeting: MeetingDetail; notes: NoteRow[]; notesState: NotesState | null; tasks: TaskRow[]; members: MemberOption[]; chat: ChatRow[] };
  meId: string;
}) {
  const router = useRouter();
  const { toast } = useToast();
  const [meeting, setMeeting] = useState(initial.meeting);
  const [notes, setNotes] = useState(initial.notes);
  const [notesState, setNotesState] = useState<NotesState | null>(initial.notesState);
  const canReadNotes = notesState ? notesState.canRead : true;
  const canWriteNotes = notesState ? notesState.canWrite : true;
  const [tasks, setTasks] = useState(initial.tasks);
  const [chat, setChat] = useState(initial.chat);
  const [tab, setTab] = useState<Tab>("decisions");
  const [checking, setChecking] = useState(false);
  const [cancelOpen, setCancelOpen] = useState(false);
  const [rescheduleOpen, setRescheduleOpen] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const fresh = useRef<Set<string>>(new Set());
  const copyBtn = useRef<HTMLButtonElement>(null);
  const tabBody = useRef<HTMLDivElement>(null);
  const now = useNow(1000);
  const scope = useEntrance<HTMLDivElement>([meeting.id, !!now]);

  const status = deriveMeetingStatus(meeting);
  const canManage = meeting.role === "owner" || meeting.role === "admin" || meeting.role === "creator";
  const canRemove = (authorId: string) => canManage || authorId === meId;
  const canCancel = status === "scheduled" && (meeting.createdBy === meId || canManage);

  const byTime = <T extends { createdAt: Date }>(a: T, b: T) => +new Date(a.createdAt) - +new Date(b.createdAt);
  const decisions = useMemo(() => notes.filter((n) => n.type === "decision").sort(byTime), [notes]);
  const plainNotes = useMemo(() => notes.filter((n) => n.type === "note").sort(byTime), [notes]);
  const openTasks = tasks.filter((t) => t.status === "open").length;

  const reloadContinuity = useCallback(async () => {
    const [n, t] = await Promise.all([getNotesState(meeting.id), listMeetingTasks(meeting.id)]);
    if (n.ok) {
      setNotesState(n.data);
      setNotes(n.data.notes ?? []);
    }
    if (t.ok) setTasks(t.data);
  }, [meeting.id]);

  const reloadMeeting = useCallback(async () => {
    const res = await getMeetingDetail(meeting.id);
    if (res.ok) setMeeting(res.data);
  }, [meeting.id]);

  const reloadLive = useCallback(
    () => Promise.allSettled([reloadContinuity(), listMessages(meeting.id).then((rows) => setChat([...rows].sort(byTime))), reloadMeeting()]),
    [meeting.id, reloadContinuity, reloadMeeting]
  );
  usePolling(reloadLive, 8000, { enabled: status === "live", immediate: false });

  useEffect(() => {
    fresh.current.forEach((id) => enterRow(document.querySelector(`[data-row="${id}"]`)));
    fresh.current.clear();
  }, [notes, tasks]);

  // Arriving from a message notification (#chat): bring the chat into view and clear its unread alert.
  useEffect(() => {
    if (typeof window === "undefined") return;
    markMeetingChatRead(meeting.id).catch(() => {});
    window.dispatchEvent(new Event("syntra-notifications"));
    if (window.location.hash === "#chat") setTimeout(() => document.getElementById("chat")?.scrollIntoView({ behavior: "smooth", block: "start" }), 400);
  }, [meeting.id]);

  const saveNotesAccess = async (visibility: NotesState["visibility"], access: string[]) => {
    const res = await setNotesVisibility({ meetingId: meeting.id, visibility, access });
    if (!res.ok) {
      toast({ title: "Couldn't change who can read the notes", variant: "destructive" });
      return false;
    }
    toast({ title: "Notes access updated" });
    await reloadContinuity();
    return true;
  };

  const switchTab = (t: Tab) => {
    setTab(t);
    if (tabBody.current && !prefersReducedMotion()) gsap.fromTo(tabBody.current, { autoAlpha: 0, y: 8 }, { autoAlpha: 1, y: 0, duration: dur.md, ease: ease.enter });
  };

  const addNote = async (body: string, kind: "note" | "decision") => {
    const res = await createNote({ meetingId: meeting.id, body, type: kind });
    if (!res.ok) {
      toast({ title: `Couldn't save that ${kind}`, variant: "destructive" });
      return false;
    }
    fresh.current.add(res.data.id);
    await reloadContinuity();
    return true;
  };

  const removeNote = async (id: string) => {
    const res = await deleteNote(id);
    if (!res.ok) return void toast({ title: "Couldn't remove it", variant: "destructive" });
    await new Promise<void>((done) => exitRow(document.querySelector(`[data-row="${id}"]`), done));
    setNotes((prev) => prev.filter((n) => n.id !== id));
  };

  const copyLink = async () => {
    await navigator.clipboard.writeText(meetingUrl(meeting.code));
    pulse(copyBtn.current);
    toast({ title: "Invite link copied" });
  };

  const checkRecordings = async () => {
    setChecking(true);
    try {
      const res = await reconcileRecordings(meeting.id);
      if (!res.ok) return void toast({ title: "Couldn't reach the recording service", variant: "destructive" });
      toast({ title: res.data.found > 0 ? `Found ${res.data.found} recording${res.data.found > 1 ? "s" : ""}` : "Nothing new yet" });
      await reloadMeeting();
    } finally {
      setChecking(false);
    }
  };

  const confirmCancel = async () => {
    setCancelling(true);
    try {
      await cancelMeeting(meeting.id);
      await reloadMeeting();
      setCancelOpen(false);
      toast({ title: "Meeting cancelled", description: "Reminders won't be sent." });
      router.refresh();
    } catch {
      toast({ title: "Couldn't cancel this meeting", variant: "destructive" });
    } finally {
      setCancelling(false);
    }
  };

  if (!now) return <PageSkeleton wide />;

  const anchorDate = meeting.startedAt ?? meeting.scheduledAt ?? meeting.createdAt;
  const planned = meeting.durationMinutes < 60 ? `${meeting.durationMinutes} min planned` : `${Math.round((meeting.durationMinutes / 60) * 10) / 10} h planned`;
  const length = meeting.startedAt
    ? meeting.endedAt
      ? span(meeting.startedAt, meeting.endedAt)
      : status === "live"
        ? timecode((now.getTime() - +new Date(meeting.startedAt)) / 1000)
        : null
    : status === "scheduled"
      ? planned
      : null;
  const url = meetingUrl(meeting.code);
  const people = [...meeting.participants].sort((a, b) => +new Date(a.joinedAt) - +new Date(b.joinedAt));

  const tabs: { id: Tab; label: string; count: number; icon: typeof Gavel }[] = [
    { id: "decisions", label: "Decisions", count: decisions.length, icon: Gavel },
    { id: "notes", label: "Notes", count: plainNotes.length, icon: NotebookPen },
    { id: "tasks" as const, label: "Tasks", count: openTasks, icon: ListTodo },
  ];

  return (
    <div ref={scope} className="mx-auto flex w-full max-w-[1480px] flex-col gap-5">
      {/* ——— header ——— */}
      <header data-enter className="flex flex-wrap items-center gap-4">
        <Hint label="Back to meetings">
          <Link href="/meetings" className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-sheet text-content-2 ring-1 ring-inset ring-hairline transition-colors hover:text-content" aria-label="Back to meetings">
            <ArrowLeft className="h-[18px] w-[18px]" />
          </Link>
        </Hint>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            {statusPill(status)}
            <span className="flex items-center gap-1.5 truncate text-[12px] font-semibold text-content-3">
              <WorkspaceGlyph name={meeting.workspaceName ?? "Personal"} size={16} />
              {meeting.workspaceName ?? "Personal"}
            </span>
          </div>
          <h1 className={cn("mt-1.5 truncate text-[24px] font-bold leading-tight tracking-head sm:text-[26px]", status === "cancelled" ? "text-content-3 line-through" : "text-content")}>
            {meeting.title}
          </h1>
        </div>

        <div className="flex w-full flex-wrap items-center gap-2 md:w-auto">
          {isMeetingJoinable(status) && (
            <div className="flex min-w-0 flex-1 items-center gap-2 rounded-full bg-sheet py-1.5 pl-4 pr-1.5 ring-1 ring-inset ring-hairline md:w-[320px] md:flex-none">
              <span className="min-w-0 flex-1 truncate font-mono text-[12px] text-content-2">{url.replace(/^https?:\/\//, "")}</span>
              <button ref={copyBtn} onClick={copyLink} className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-tile text-content ring-1 ring-inset ring-hairline" aria-label="Copy invite link">
                <Copy className="h-3.5 w-3.5" strokeWidth={2} />
              </button>
            </div>
          )}
          {isMeetingJoinable(status) && (
            <Button asChild variant={status === "live" ? "danger-solid" : "primary"} size="lg">
              <Link href={`/meeting/${meeting.code}`}>
                {status === "live" ? "Join now" : "Open lobby"} <ArrowRight />
              </Link>
            </Button>
          )}
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button className="grid h-11 w-11 place-items-center rounded-full bg-sheet text-content-2 ring-1 ring-inset ring-hairline hover:text-content" aria-label="More">
                <MoreHorizontal className="h-[18px] w-[18px]" />
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem onSelect={copyLink}>
                <Copy /> Copy invite link
              </DropdownMenuItem>
              {meeting.workspaceId && (
                <DropdownMenuItem onSelect={() => router.push(`/workspaces/${meeting.workspaceId}`)}>
                  <ArrowRight /> Go to {meeting.workspaceName ?? "workspace"}
                </DropdownMenuItem>
              )}
              {status === "ended" && (
                <DropdownMenuItem onSelect={checkRecordings}>
                  <RefreshCw /> Look for recordings again
                </DropdownMenuItem>
              )}
              {canCancel && (
                <>
                  <DropdownMenuItem onSelect={() => setRescheduleOpen(true)}>
                    <CalendarDays /> Reschedule or invite…
                  </DropdownMenuItem>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem tone="danger" onSelect={() => setCancelOpen(true)}>
                    <X /> Cancel meeting…
                  </DropdownMenuItem>
                </>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </header>

      <div className="grid grid-cols-[minmax(0,1fr)] gap-3 xl:grid-cols-[minmax(0,1fr)_380px]">
        {/* ——— main ——— */}
        <div className="flex min-w-0 flex-col gap-3">
          <Hero meeting={meeting} status={status} now={now} checking={checking} onCheck={checkRecordings} />

          <Panel data-enter className="p-2">
            {notesState && (
              <div className="flex flex-wrap items-center justify-between gap-2 px-2 pb-2.5 pt-1">
                <span className="text-[12px] font-semibold text-content-3">Notes and decisions are visible to</span>
                <NotesAccess state={notesState} onSave={saveNotesAccess} />
              </div>
            )}
            <div className="grid gap-1.5 rounded-[18px] bg-sunken p-1.5" style={{ gridTemplateColumns: `repeat(${tabs.length}, minmax(0, 1fr))` }} role="tablist">
              {tabs.map((t) => (
                <button
                  key={t.id}
                  role="tab"
                  aria-selected={tab === t.id}
                  onClick={() => switchTab(t.id)}
                  className={cn(
                    "flex h-11 items-center justify-center gap-2 rounded-[14px] text-[13.5px] font-bold transition-colors",
                    tab === t.id ? "bg-brand/[0.18] text-content ring-1 ring-inset ring-brand/40" : "text-content-2 hover:bg-content/[0.04] hover:text-content"
                  )}
                >
                  <t.icon className="h-4 w-4" strokeWidth={1.9} />
                  {t.label}
                  {t.count > 0 && <span className={cn("rounded-full px-1.5 text-[11px]", tab === t.id ? "bg-brand/25" : "bg-tile text-content-3")}>{t.count}</span>}
                </button>
              ))}
            </div>

            <div ref={tabBody} className="px-3 pb-3 pt-4" role="tabpanel">
              {(tab === "decisions" || tab === "notes") && !canReadNotes && notesState && (
                <Empty
                  icon={<Lock />}
                  title="These notes are restricted"
                  body={notesState.visibility === "host" ? `Only ${notesState.hostName} can read them.` : `${notesState.hostName} shared them with selected people only.`}
                  className="py-10"
                />
              )}
              {tab === "decisions" && canReadNotes && (
                <div className="flex flex-col gap-3">
                  {decisions.length === 0 ? (
                    <Empty icon={<Gavel />} title={status === "scheduled" ? "No decisions yet" : "Nothing recorded as decided"} body="Write each decision as one clear sentence so it can be found later." className="py-8" />
                  ) : (
                    <ol className="flex flex-col gap-2">
                      {decisions.map((d, i) => (
                        <li key={d.id} data-row={d.id} className="group/row flex gap-3 rounded-2xl bg-sunken p-4 ring-1 ring-inset ring-hairline">
                          <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-gold font-mono text-[12px] font-bold text-gold-on">{i + 1}</span>
                          <div className="min-w-0 flex-1">
                            <p className="text-[14.5px] font-semibold leading-relaxed text-content">{d.body}</p>
                            <p className="mt-1.5 text-[12px] text-content-3">
                              {d.authorName} · {clock(d.createdAt)}
                            </p>
                          </div>
                          {canRemove(d.authorId) && <RemoveButton label="decision" onConfirm={() => removeNote(d.id)} />}
                        </li>
                      ))}
                    </ol>
                  )}
                  {status !== "cancelled" && canWriteNotes && <Composer kind="decision" placeholder="Record a decision…" onSubmit={addNote} />}
                </div>
              )}

              {tab === "notes" && canReadNotes && (
                <div className="flex flex-col gap-3">
                  {plainNotes.length === 0 ? (
                    <Empty icon={<NotebookPen />} title={status === "scheduled" ? "Add an agenda" : "No notes taken"} body={status === "scheduled" ? "Anything written here is waiting for everyone when they arrive." : undefined} className="py-8" />
                  ) : (
                    <ol className="flex flex-col">
                      {plainNotes.map((n) => (
                        <li key={n.id} data-row={n.id} className="group/row flex gap-3 rounded-2xl px-2 py-3">
                          <Avatar name={n.authorName} size={32} />
                          <div className="min-w-0 flex-1">
                            <p className="flex items-center gap-2 text-[12.5px]">
                              <span className="font-bold text-content">{n.authorName}</span>
                              <span className="h-1 w-1 rounded-full bg-content-3" />
                              <span className="font-mono text-[11.5px] text-content-3">{clock(n.createdAt)}</span>
                            </p>
                            <p className="mt-1 whitespace-pre-wrap text-[13.5px] leading-relaxed text-content-2">{n.body}</p>
                          </div>
                          {canRemove(n.authorId) && <RemoveButton label="note" onConfirm={() => removeNote(n.id)} />}
                        </li>
                      ))}
                    </ol>
                  )}
                  {status !== "cancelled" && canWriteNotes && <Composer kind="note" placeholder="Write a note…" onSubmit={addNote} />}
                </div>
              )}

              {tab === "tasks" && (
                <TaskList meetingId={meeting.id} tasks={tasks} setTasks={setTasks} members={initial.members} canRemove={canRemove} meId={meId} reload={reloadContinuity} fresh={fresh} disabled={status === "cancelled" || meeting.role === "attendee"} now={now} />
              )}
            </div>
          </Panel>
        </div>

        {/* ——— right ——— */}
        <div className="flex min-w-0 flex-col gap-3">
          <Panel data-enter>
            <PanelHeader icon={<Users />} title="Participants" subtitle={people.length ? `${people.length} joined` : status === "scheduled" ? "No one yet" : "No one joined"} />
            {people.length > 0 && (
              <ul className="px-2 pb-3">
                {people.map((p, i) => (
                  <li key={i} className="flex items-center gap-3 rounded-2xl px-3 py-2.5">
                    <Avatar name={p.name} src={p.image} size={38} />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-[13.5px] font-bold text-content">
                        {p.name}
                        {p.role === "host" && <span className="ml-1.5 text-[11px] font-semibold text-content-3">Host</span>}
                      </p>
                      <p className="truncate text-[12px] text-content-3">
                        {p.isGuest ? "Guest · " : ""}
                        {clock(p.joinedAt)} – {p.leftAt ? clock(p.leftAt) : status === "live" ? "now" : "—"}
                      </p>
                    </div>
                    {p.leftAt && <Pill tone="muted">{span(p.joinedAt, p.leftAt)}</Pill>}
                  </li>
                ))}
              </ul>
            )}
          </Panel>

          <Panel data-enter id="chat" className="scroll-mt-24">
            <PanelHeader icon={<MessageSquare />} title="Chat" subtitle={chat.length ? `${chat.length} messages` : "Nothing said in the chat"} />
            {chat.length > 0 && (
              <ol className="flex max-h-[440px] flex-col gap-3 overflow-y-auto px-5 pb-5">
                {chat.map((m) => (
                  <li key={m.id} className="flex gap-2.5">
                    <Avatar name={m.authorName} size={28} />
                    <div className="min-w-0">
                      <p className="text-[11.5px] text-content-3">
                        <span className="font-semibold text-content-2">{m.authorName}</span> · {clock(m.createdAt)}
                      </p>
                      <p className="mt-1 w-fit max-w-full break-words rounded-2xl rounded-tl-md bg-sunken px-3.5 py-2 text-[13px] leading-relaxed text-content ring-1 ring-inset ring-hairline">
                        <MessageText body={m.body} />
                      </p>
                      <LinkPreviews meetingId={meeting.id} messageId={m.id} body={m.body} className="max-w-[420px]" />
                    </div>
                  </li>
                ))}
              </ol>
            )}
          </Panel>

          <Panel data-enter className="p-5">
            <dl className="grid grid-cols-2 gap-4 text-[12.5px]">
              {[
                { icon: CalendarDays, k: "Date", v: longDate(anchorDate) },
                { icon: Clock3, k: status === "live" ? "Running" : "Length", v: length ?? "—" },
                { icon: Clapperboard, k: "Recordings", v: String(meeting.recordings.length) },
                { icon: CheckCircle2, k: "Open tasks", v: String(openTasks) },
              ].map((r) => (
                <div key={r.k} className="flex gap-2.5">
                  <r.icon className="mt-0.5 h-4 w-4 shrink-0 text-content-3" strokeWidth={1.8} />
                  <div className="min-w-0">
                    <dt className="text-content-3">{r.k}</dt>
                    <dd className="mt-0.5 truncate font-bold text-content">{r.v}</dd>
                  </div>
                </div>
              ))}
            </dl>
          </Panel>
        </div>
      </div>

      <RescheduleDialog open={rescheduleOpen} onOpenChange={setRescheduleOpen} meeting={meeting} onSaved={() => void reloadMeeting()} />

      <Dialog open={cancelOpen} onOpenChange={setCancelOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Cancel this meeting?</DialogTitle>
            <DialogDescription>
              <span className="font-semibold text-content">{meeting.title}</span> will be marked cancelled and reminders stop. Invitees are told. Its notes stay.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setCancelOpen(false)}>
              Keep it
            </Button>
            <Button variant="danger-solid" disabled={cancelling} onClick={confirmCancel}>
              {cancelling ? "Cancelling…" : "Cancel meeting"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

/* ——————————————————————— hero ——————————————————————— */

function Hero({ meeting, status, now, checking, onCheck }: { meeting: MeetingDetail; status: MeetingStatus; now: Date; checking: boolean; onCheck: () => void }) {
  if (meeting.recordings.length > 0) {
    return (
      <Panel data-enter className="p-2">
        <RecordingWindow recordings={meeting.recordings} />
      </Panel>
    );
  }

  if (status === "scheduled" && meeting.scheduledAt) {
    const u = until(meeting.scheduledAt, now);
    const face = u.past ? "00:00:00" : u.days > 0 ? `${u.days}d ${two(u.hours)}h ${two(u.minutes)}m` : `${two(u.hours)}:${two(u.minutes)}:${two(u.seconds)}`;
    return (
      <Panel data-enter className="tone-signal flex min-h-[280px] flex-col justify-between overflow-hidden p-6 sm:p-8">
        <Pill tone="signal" className="self-start">
          <CalendarDays className="h-3.5 w-3.5" /> {dayDiff(meeting.scheduledAt, now) === 0 ? "Today" : longDate(meeting.scheduledAt)} · {clock(meeting.scheduledAt)}
        </Pill>
        <div className="mt-10">
          <RollingDigits value={face} className="text-[48px] font-semibold leading-none tracking-[-0.05em] text-content sm:text-[64px]" />
          <p className="mt-2 text-[13px] font-semibold text-content-2">until it starts · {relative(meeting.scheduledAt, now)}</p>
        </div>
        <p className="mt-6 max-w-[34rem] text-[13px] text-content-3">Share the invite link ahead of time. Guests knock in the lobby and you let them in.</p>
      </Panel>
    );
  }

  return (
    <Panel data-enter className="surface-studio flex aspect-[21/9] min-h-[220px] flex-col items-center justify-center overflow-hidden rounded-panel p-6 text-center">
      <span className="grid h-14 w-14 place-items-center rounded-full bg-tile ring-1 ring-inset ring-hairline">
        <Clapperboard className="h-6 w-6 text-content-2" strokeWidth={1.6} />
      </span>
      <p className="mt-4 text-[15px] font-bold text-content">
        {status === "live" ? "Recording will appear here" : status === "cancelled" ? "This meeting was cancelled" : "No recording for this meeting"}
      </p>
      <p className="mt-1 max-w-[26rem] text-[12.5px] text-content-3">
        {status === "live" ? "If someone records in the room, it's processed and attached here after the meeting ends." : status === "ended" ? "The notes, decisions and attendance are still the record." : "It never started, so there's nothing to play."}
      </p>
      {status === "ended" && (
        <Button variant="soft" size="sm" className="mt-4" onClick={onCheck} disabled={checking}>
          <RefreshCw className={cn(checking && "animate-spin")} /> {checking ? "Looking…" : "Look again"}
        </Button>
      )}
    </Panel>
  );
}

/* ——————————————————————— tasks ——————————————————————— */

function TaskList({
  meetingId,
  tasks,
  setTasks,
  members,
  canRemove,
  meId,
  reload,
  fresh,
  disabled,
  now,
}: {
  meetingId: string;
  tasks: TaskRow[];
  setTasks: React.Dispatch<React.SetStateAction<TaskRow[]>>;
  members: MemberOption[];
  canRemove: (authorId: string) => boolean;
  meId: string;
  reload: () => Promise<void>;
  fresh: React.MutableRefObject<Set<string>>;
  disabled: boolean;
  now: Date;
}) {
  const { toast } = useToast();
  const [title, setTitle] = useState("");
  const [assignee, setAssignee] = useState(UNASSIGNED);
  const [due, setDue] = useState("");
  const [busy, setBusy] = useState(false);
  const sorted = [...tasks].sort((a, b) => (a.status === b.status ? 0 : a.status === "open" ? -1 : 1));

  const add = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || busy) return;
    setBusy(true);
    try {
      const res = await createTask({
        meetingId,
        title: title.trim(),
        assigneeId: assignee === UNASSIGNED ? undefined : assignee,
        dueAt: due ? new Date(`${due}T17:00:00`).toISOString() : undefined,
      });
      if (!res.ok) return void toast({ title: "Couldn't add that task", variant: "destructive" });
      fresh.current.add(res.data.id);
      setTitle("");
      setAssignee(UNASSIGNED);
      setDue("");
      await reload();
    } finally {
      setBusy(false);
    }
  };

  const toggle = async (t: TaskRow) => {
    const next = t.status === "done" ? "open" : "done";
    setTasks((prev) => prev.map((x) => (x.id === t.id ? { ...x, status: next } : x)));
    const res = await updateTaskStatus({ taskId: t.id, status: next });
    if (!res.ok) {
      setTasks((prev) => prev.map((x) => (x.id === t.id ? { ...x, status: t.status } : x)));
      toast({ title: "Only the assignee, its author or an admin can change that", variant: "destructive" });
    }
  };

  const remove = async (id: string) => {
    const res = await deleteTask(id);
    if (!res.ok) return void toast({ title: "Couldn't remove that task", variant: "destructive" });
    await new Promise<void>((done) => exitRow(document.querySelector(`[data-row="${id}"]`), done));
    setTasks((prev) => prev.filter((t) => t.id !== id));
  };

  return (
    <div className="flex flex-col gap-3">
      {tasks.length === 0 ? (
        <Empty icon={<ListTodo />} title="No follow-ups yet" body="Capture who does what next, with a due date if it matters." className="py-8" />
      ) : (
        <ul className="flex flex-col">
          {sorted.map((t) => {
            const overdue = t.status === "open" && t.dueAt && dayDiff(t.dueAt, now) < 0;
            return (
              <li key={t.id} data-row={t.id} className="group/row flex items-center gap-3 overflow-hidden rounded-2xl px-2 py-3 transition-colors hover:bg-content/[0.03]">
                <Checkbox checked={t.status === "done"} onCheckedChange={() => toggle(t)} aria-label={t.status === "done" ? `Reopen ${t.title}` : `Complete ${t.title}`} />
                <span className={cn("min-w-0 flex-1 truncate text-[13.5px] font-semibold", t.status === "done" ? "text-content-3 line-through" : "text-content")}>{t.title}</span>
                {t.assigneeName && (
                  <span className="hidden items-center gap-1.5 text-[12px] font-semibold text-content-2 sm:flex">
                    <Avatar name={t.assigneeName} size={22} />
                    {t.assigneeName}
                  </span>
                )}
                {t.dueAt && <Pill tone={overdue ? "live" : "neutral"}>{overdue ? "Overdue" : shortDate(t.dueAt)}</Pill>}
                {canRemove(t.authorId) && <RemoveButton label="task" onConfirm={() => remove(t.id)} />}
              </li>
            );
          })}
        </ul>
      )}
      {!disabled && (
        <form onSubmit={add} className="flex flex-wrap items-center gap-2 rounded-[20px] bg-sunken p-1.5 ring-1 ring-inset ring-hairline focus-within:ring-signal/60">
          <input
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            maxLength={200}
            placeholder="Add a task…"
            aria-label="New task"
            className="h-10 min-w-[10rem] flex-1 bg-transparent pl-3 text-[13.5px] text-content outline-none placeholder:text-content-3"
          />
          <Select value={assignee} onValueChange={setAssignee}>
            <SelectTrigger variant="inline" className="h-9" aria-label="Assignee">
              <SelectValue />
            </SelectTrigger>
            <SelectContent align="end">
              <SelectItem value={UNASSIGNED}>Unassigned</SelectItem>
              {members.map((m) => (
                <SelectItem key={m.userId} value={m.userId}>
                  {m.userId === meId ? `${m.name} (you)` : m.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <input
            type="date"
            value={due}
            min={toDateInput(new Date())}
            onChange={(e) => setDue(e.target.value)}
            aria-label="Due date"
            className={cn("h-9 rounded-full bg-tile px-3 text-[12.5px] font-semibold outline-none ring-1 ring-inset ring-hairline", due ? "text-content" : "text-content-3")}
          />
          <Button type="submit" size="sm" className="h-9" disabled={!title.trim() || busy}>
            {busy ? "Adding…" : "Add task"}
          </Button>
        </form>
      )}
    </div>
  );
}
