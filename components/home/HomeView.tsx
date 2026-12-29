"use client";

import { useUser } from "@clerk/nextjs";
import {
  ArrowRight,
  ArrowUpRight,
  CalendarClock,
  CalendarDays,
  CalendarPlus,
  CheckCircle2,
  Clapperboard,
  Clock3,
  Copy,
  DoorOpen,
  Gavel,
  Link2,
  ListTodo,
  Play,
  Video,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useRef, useState } from "react";

import type { MyMeeting, MyRecording, MyTask } from "@/actions/library.actions";
import { updateTaskStatus } from "@/actions/tasks.actions";
import { useShell } from "@/components/shell/ShellProvider";
import { Empty, PageHeader, Panel, PanelHeader, Pill, Skeleton, StatusDot } from "@/components/ui/bits";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import RollingDigits from "@/components/ui/RollingDigits";
import { useToast } from "@/hooks/use-toast";
import { clock, dayDiff, durationWords, isSameDay, meetingUrl, parseMeetingLink, shortDate, startOfDay, timecode, until } from "@/lib/format";
import { deriveMeetingStatus } from "@/lib/meeting-status";
import { exitRow, pulse, useEntrance } from "@/lib/motion";
import { useNow } from "@/lib/useNow";
import { cn } from "@/lib/utils";

import ActivityChart from "./ActivityChart";
import DotField from "./DotField";

const two = (n: number) => String(n).padStart(2, "0");

function greeting(h: number) {
  if (h < 5) return "Working late";
  if (h < 12) return "Good morning";
  if (h < 18) return "Good afternoon";
  return "Good evening";
}

/**
 * The dashboard answers "what's happening, and what do I do next" in one
 * screen: the next meeting with a one-click join, quick ways to start or
 * join, the week in numbers and time, what's on your plate, and a right
 * rail with today's schedule, the latest recordings and decisions.
 */
export default function HomeView({
  meetings,
  tasks: initialTasks,
  recordings,
  failed,
}: {
  meetings: MyMeeting[];
  tasks: MyTask[];
  recordings: MyRecording[];
  failed: boolean;
}) {
  const { user } = useUser();
  const { startNow, openSchedule, starting } = useShell();
  const now = useNow(1000);
  const scope = useEntrance<HTMLDivElement>([!!now]);
  const [tasks, setTasks] = useState(initialTasks);
  const { toast } = useToast();
  const minute = now ? Math.floor(now.getTime() / 60_000) : 0;

  const live = useMemo(() => meetings.filter((m) => deriveMeetingStatus(m) === "live"), [meetings]);
  const upcoming = useMemo(
    () =>
      meetings
        .filter((m) => deriveMeetingStatus(m) === "scheduled" && m.scheduledAt && +new Date(m.scheduledAt) > minute * 60_000 - 15 * 60_000)
        .sort((a, b) => +new Date(a.scheduledAt!) - +new Date(b.scheduledAt!)),
    [meetings, minute]
  );
  const next = live[0] ?? upcoming[0] ?? null;

  const kpis = useMemo(() => {
    if (!now) return null;
    const week = 7 * 86_400_000;
    const inWindow = (m: MyMeeting, from: number, to: number) => m.startedAt && +new Date(m.startedAt) >= from && +new Date(m.startedAt) < to;
    const t = now.getTime();
    const thisW = meetings.filter((m) => inWindow(m, t - week, t));
    const lastW = meetings.filter((m) => inWindow(m, t - 2 * week, t - week));
    const mins = (rows: MyMeeting[]) => rows.reduce((s, m) => s + (m.endedAt ? (+new Date(m.endedAt) - +new Date(m.startedAt!)) / 60_000 : 0), 0);
    const dec = (rows: MyMeeting[]) => rows.reduce((s, m) => s + m.decisionCount, 0);
    const delta = (a: number, b: number) => (b === 0 ? (a > 0 ? 100 : 0) : Math.round(((a - b) / b) * 100));
    return [
      { label: "Meetings this week", value: String(thisW.length), delta: delta(thisW.length, lastW.length), icon: Video },
      { label: "Time in meetings", value: durationWords(Math.round(mins(thisW) * 60)), delta: delta(mins(thisW), mins(lastW)), icon: Clock3 },
      { label: "Decisions made", value: String(dec(thisW)), delta: delta(dec(thisW), dec(lastW)), icon: Gavel },
      { label: "Open tasks", value: String(tasks.length), delta: null as number | null, icon: ListTodo },
    ];
  }, [meetings, tasks.length, now]);

  const decided = useMemo(
    () =>
      meetings
        .filter((m) => m.latestDecision)
        .sort((a, b) => +new Date(b.endedAt ?? b.startedAt ?? b.createdAt) - +new Date(a.endedAt ?? a.startedAt ?? a.createdAt))
        .slice(0, 3),
    [meetings]
  );

  const completeTask = async (task: MyTask) => {
    await new Promise<void>((done) => exitRow(document.querySelector(`[data-task="${task.id}"]`), done));
    setTasks((prev) => prev.filter((x) => x.id !== task.id));
    const res = await updateTaskStatus({ taskId: task.id, status: "done" });
    if (!res.ok) {
      setTasks((prev) => [task, ...prev]);
      toast({ title: "Couldn't complete that task", variant: "destructive" });
    } else toast({ title: "Task completed", description: task.title });
  };

  if (!now) return <DashboardSkeleton />;

  const firstName = user?.firstName || user?.username || "";
  const todayCount = meetings.filter((m) => {
    const at = m.startedAt ?? m.scheduledAt;
    return at && isSameDay(at, now) && deriveMeetingStatus(m) !== "cancelled";
  }).length;

  return (
    <div ref={scope} className="mx-auto flex w-full max-w-[1480px] flex-col gap-5">
      <PageHeader
        eyebrow={
          <>
            <span className={cn("h-1.5 w-1.5 rounded-full", live.length ? "animate-pulse-live bg-danger" : "bg-brand")} />
            {live.length ? `${live.length} live now` : todayCount ? `${todayCount} on today's schedule` : "Nothing scheduled today"}
          </>
        }
        title={
          // the site's weight contrast: the greeting light, you heavy
          firstName ? (
            <>
              <span className="font-light text-content-2">{greeting(now.getHours())},</span> {firstName}
            </>
          ) : (
            greeting(now.getHours())
          )
        }
        subtitle="Here's what's happening across your meetings and workspaces."
        actions={
          <>
            <span className="hidden h-10 items-center gap-2 rounded-full bg-sheet px-4 text-[13px] font-semibold text-content-2 ring-1 ring-inset ring-hairline sm:inline-flex">
              <CalendarDays className="h-4 w-4 text-content-3" strokeWidth={1.8} />
              {now.toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short", year: "numeric" })}
            </span>
            <Button variant="soft" onClick={openSchedule}>
              <CalendarPlus /> Schedule
            </Button>
            <Button onClick={() => startNow()} disabled={starting}>
              <Video /> {starting ? "Opening…" : "Start meeting"}
            </Button>
          </>
        }
      />

      {failed && <p className="rounded-2xl bg-danger/10 px-4 py-3 text-[13px] font-semibold text-danger">Some of your meetings couldn&apos;t be loaded. Refresh in a moment.</p>}

      <div className="grid grid-cols-[minmax(0,1fr)] gap-3 xl:grid-cols-[minmax(0,1fr)_368px]">
        {/* ——————————— main column ——————————— */}
        <div className="flex min-w-0 flex-col gap-3">
          <div className="grid grid-cols-[minmax(0,1fr)] gap-3 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
            <NextUp meeting={next} now={now} onStart={() => startNow()} onSchedule={openSchedule} starting={starting} />
            <QuickActions />
          </div>

          {kpis && (
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              {kpis.map((k) => (
                <Panel key={k.label} data-enter className="bg-raised p-4">
                  <div className="flex items-center justify-between gap-2">
                    <p className="truncate text-[12.5px] font-semibold text-content-2">{k.label}</p>
                    <k.icon className="h-4 w-4 shrink-0 text-content-3" strokeWidth={1.8} aria-hidden />
                  </div>
                  <p className="tnum mt-2.5 text-[28px] font-bold leading-none tracking-head text-content">{k.value}</p>
                  <div className="mt-3 border-t border-hairline pt-2.5 text-[11.5px] font-medium text-content-3">
                    {k.delta === null ? (
                      <>{tasks.filter((t) => t.dueAt && dayDiff(t.dueAt, now) < 0).length} overdue</>
                    ) : k.delta === 0 ? (
                      <>Same as last week</>
                    ) : (
                      <>
                        <span className={cn("font-semibold", k.delta > 0 ? "text-ok" : "text-warn")}>
                          {k.delta > 0 ? "Up" : "Down"} {Math.abs(k.delta)}%
                        </span>{" "}
                        on last week
                      </>
                    )}
                  </div>
                </Panel>
              ))}
            </div>
          )}

          <Panel data-enter>
            <PanelHeader title="Meeting activity" subtitle="Time spent in meetings, by day" />
            <ActivityChart meetings={meetings} now={now} />
          </Panel>

          <Panel data-enter>
            <PanelHeader
              title={
                <span className="flex items-center gap-2">
                  Your open tasks <Pill>{tasks.length}</Pill>
                </span>
              }
              subtitle="Assigned to you in any meeting"
            />
            {tasks.length === 0 ? (
              <Empty icon={<CheckCircle2 />} title="You're all caught up" body="Tasks assigned to you in any meeting gather here." />
            ) : (
              <ul className="px-2 pb-2">
                {tasks.slice(0, 6).map((t) => {
                  const overdue = t.dueAt && dayDiff(t.dueAt, now) < 0;
                  const dueToday = t.dueAt && dayDiff(t.dueAt, now) === 0;
                  return (
                    <li key={t.id} data-task={t.id} className="group grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3 overflow-hidden rounded-2xl px-3 py-3 transition-colors hover:bg-content/[0.03] sm:grid-cols-[auto_minmax(0,1fr)_10rem_7rem]">
                      <Checkbox onCheckedChange={() => completeTask(t)} aria-label={`Complete ${t.title}`} />
                      <div className="min-w-0">
                        <p className="truncate text-[13.5px] font-semibold text-content">{t.title}</p>
                        {t.meetingId ? (
                          <Link href={`/meetings/${t.meetingId}`} className="block truncate text-[12px] text-content-3 hover:text-content-2">
                            {t.meetingTitle}
                          </Link>
                        ) : (
                          <p className="text-[12px] text-content-3">No meeting</p>
                        )}
                      </div>
                      <span className="hidden truncate sm:block">
                        <Pill>{t.workspaceName}</Pill>
                      </span>
                      <span className="flex justify-end">
                        {t.dueAt ? (
                          <Pill tone={overdue ? "live" : dueToday ? "warn" : "neutral"}>
                            <CalendarClock className="h-3.5 w-3.5" strokeWidth={1.8} />
                            {overdue ? "Overdue" : dueToday ? "Today" : shortDate(t.dueAt)}
                          </Pill>
                        ) : (
                          <span className="text-[12px] text-content-3">No date</span>
                        )}
                      </span>
                    </li>
                  );
                })}
              </ul>
            )}
          </Panel>
        </div>

        {/* ——————————— right rail ——————————— */}
        <div className="flex min-w-0 flex-col gap-3">
          <Today meetings={meetings} now={now} />

          <Panel data-enter>
            <PanelHeader
              icon={<Clapperboard />}
              title="Recent recordings"
              subtitle={recordings.length ? (recordings.length === 1 ? "Your latest recording" : `${recordings.length} latest recordings`) : "Nothing recorded yet"}
              actions={
                <Link href="/recordings" className="text-[12px] font-semibold text-content-3 hover:text-content">
                  View all
                </Link>
              }
            />
            {recordings.length === 0 ? (
              <p className="px-5 pb-5 text-[12.5px] text-content-3">Hit Record in any meeting and the take lands here once it&apos;s processed.</p>
            ) : (
              <ul className="px-2 pb-2">
                {recordings.map((r) => (
                  <li key={r.id}>
                    <Link href={`/meetings/${r.meetingId}`} className="group flex items-center gap-3 rounded-2xl p-2.5 transition-colors hover:bg-content/[0.04]">
                      <span className="relative block aspect-video w-[92px] shrink-0 overflow-hidden rounded-xl bg-sunken ring-1 ring-inset ring-hairline">
                        {r.status === "ready" && r.url ? (
                          <video src={`${r.url}#t=1`} muted preload="metadata" className="h-full w-full object-cover" />
                        ) : (
                          <span className="grid h-full place-items-center">
                            <Clapperboard className="h-4 w-4 text-content-3" />
                          </span>
                        )}
                        <span className="absolute inset-0 grid place-items-center bg-black/30 opacity-0 transition-opacity group-hover:opacity-100">
                          <Play className="h-4 w-4 text-white" fill="currentColor" />
                        </span>
                        {r.durationS ? <span className="absolute bottom-1 right-1 rounded-md bg-black/70 px-1 font-mono text-[9.5px] text-white">{timecode(r.durationS)}</span> : null}
                      </span>
                      <span className="min-w-0">
                        <span className="block truncate text-[13px] font-semibold text-content">{r.meetingTitle}</span>
                        <span className="block truncate text-[11.5px] text-content-3">
                          {r.workspaceName ?? "Personal"} · {shortDate(r.meetingStartedAt ?? r.createdAt)}
                        </span>
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </Panel>

          <Panel data-enter>
            <PanelHeader icon={<Gavel />} title="Latest decisions" subtitle="What your meetings settled" />
            {decided.length === 0 ? (
              <p className="px-5 pb-5 text-[12.5px] text-content-3">Record decisions in a meeting&apos;s notes and they&apos;ll show up here.</p>
            ) : (
              <ul className="flex flex-col gap-4 px-5 pb-5">
                {decided.map((m) => (
                  <li key={m.id}>
                    <div className="flex items-center justify-between gap-2">
                      <Link href={`/meetings/${m.id}`} className="truncate text-[12.5px] font-bold text-content hover:underline">
                        {m.title}
                      </Link>
                      <span className="shrink-0 text-[11px] text-content-3">{shortDate(m.endedAt ?? m.startedAt ?? m.createdAt)}</span>
                    </div>
                    <p className="mt-2 rounded-2xl rounded-tl-md bg-sunken px-3.5 py-2.5 text-[13px] leading-relaxed text-content ring-1 ring-inset ring-hairline">{m.latestDecision}</p>
                  </li>
                ))}
              </ul>
            )}
          </Panel>
        </div>
      </div>
    </div>
  );
}

/* ——————————————————————— next up ——————————————————————— */

function NextUp({ meeting, now, onStart, onSchedule, starting }: { meeting: MyMeeting | null; now: Date; onStart: () => void; onSchedule: () => void; starting: boolean }) {
  const { toast } = useToast();
  const copyBtn = useRef<HTMLButtonElement>(null);

  if (!meeting) {
    return (
      <Panel data-enter className="tone-signal-wash relative isolate flex flex-col justify-between overflow-hidden p-6">
        <DotField />
        <div>
          <Pill tone="muted">Calendar clear</Pill>
          <h2 className="mt-4 text-[22px] font-bold leading-tight tracking-head text-content">No meetings coming up</h2>
          <p className="mt-1.5 max-w-[28rem] text-[13px] text-content-2">Open a room right now and share the link, or schedule something for later.</p>
        </div>
        <div className="mt-6 flex flex-wrap gap-2">
          <Button variant="contrast" onClick={onStart} disabled={starting}>
            <Video /> {starting ? "Opening…" : "Start now"}
          </Button>
          <Button variant="soft" onClick={onSchedule}>
            <CalendarPlus /> Schedule
          </Button>
        </div>
      </Panel>
    );
  }

  const isLive = deriveMeetingStatus(meeting) === "live";
  const at = new Date((isLive ? meeting.startedAt : meeting.scheduledAt)!);
  const u = until(at, now);
  const face = isLive
    ? timecode((now.getTime() - at.getTime()) / 1000)
    : u.past
      ? "00:00:00"
      : u.days > 0
        ? `${u.days}d ${two(u.hours)}h ${two(u.minutes)}m`
        : `${two(u.hours)}:${two(u.minutes)}:${two(u.seconds)}`;
  const url = meetingUrl(meeting.code ?? meeting.id);

  const copy = async () => {
    await navigator.clipboard.writeText(url);
    pulse(copyBtn.current);
    toast({ title: "Invite link copied" });
  };

  return (
    <Panel data-enter className={cn("relative isolate flex flex-col overflow-hidden p-6", isLive ? "tone-danger-wash" : "tone-signal-wash")}>
      <DotField />
      <div className="flex items-center justify-between gap-3">
        {isLive ? <Pill tone="live"><span className="h-1.5 w-1.5 animate-pulse-live rounded-full bg-danger" /> Live now</Pill> : <Pill tone="brand">Next up</Pill>}
        <span className="truncate text-[12px] font-semibold text-content-3">{meeting.workspaceName ?? "Personal"}</span>
      </div>

      <div className="mt-5 flex flex-wrap items-end justify-between gap-4">
        <div className="min-w-0">
          <h2 className="truncate text-[22px] font-bold leading-tight tracking-head text-content">{meeting.title}</h2>
          <p className="mt-1 text-[13px] text-content-2">
            {isLive ? `Started at ${clock(at)}` : `${dayDiff(at, now) === 0 ? "Today" : dayDiff(at, now) === 1 ? "Tomorrow" : shortDate(at)} at ${clock(at)}`}
            {meeting.participantCount > 0 && ` · ${meeting.participantCount} joined`}
          </p>
        </div>
        <div className="text-right">
          <RollingDigits value={face} className={cn("text-[30px] font-semibold leading-none tracking-[-0.04em]", isLive ? "text-danger" : "text-content")} />
          <p className="mt-1 text-[11px] font-semibold text-content-3">{isLive ? "elapsed" : "until start"}</p>
        </div>
      </div>

      <div className="mt-5 flex items-center gap-2 rounded-full bg-sunken/80 py-1.5 pl-4 pr-1.5 ring-1 ring-inset ring-hairline">
        <span className="min-w-0 flex-1 truncate font-mono text-[12px] text-content-2">{url.replace(/^https?:\/\//, "")}</span>
        <button ref={copyBtn} onClick={copy} className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-tile text-content ring-1 ring-inset ring-hairline" aria-label="Copy invite link">
          <Copy className="h-3.5 w-3.5" strokeWidth={2} />
        </button>
      </div>

      <div className="mt-4 flex flex-wrap gap-2">
        <Button asChild variant={isLive ? "danger-solid" : "contrast"}>
          <Link href={`/meeting/${meeting.code ?? meeting.id}`}>
            {isLive ? "Join now" : "Open lobby"} <ArrowRight />
          </Link>
        </Button>
        <Button asChild variant="soft">
          <Link href={`/meetings/${meeting.id}`}>Details</Link>
        </Button>
      </div>
    </Panel>
  );
}

/* ——————————————————————— quick actions ——————————————————————— */

function QuickActions() {
  const router = useRouter();
  const { startNow, openSchedule, starting, workspace } = useShell();
  const [link, setLink] = useState("");
  const [bad, setBad] = useState(false);

  const join = (e: React.FormEvent) => {
    e.preventDefault();
    const id = parseMeetingLink(link);
    if (!id) return setBad(true);
    router.push(`/meeting/${id}`);
  };

  const row = (icon: React.ReactNode, title: string, sub: string, onClick: () => void, tone: "signal" | "plain" = "plain", disabled = false) => (
    <button
      onClick={onClick}
      disabled={disabled}
      className="group flex w-full items-center gap-3 rounded-2xl p-2.5 text-left transition-colors hover:bg-content/[0.04] disabled:opacity-50"
    >
      <span className={cn("grid h-11 w-11 shrink-0 place-items-center rounded-2xl [&_svg]:h-5 [&_svg]:w-5", tone === "signal" ? "bg-brand/15 text-brand ring-1 ring-inset ring-brand/30" : "bg-tile text-content ring-1 ring-inset ring-hairline")}>
        {icon}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-[13.5px] font-bold text-content">{title}</span>
        <span className="block truncate text-[12px] text-content-3">{sub}</span>
      </span>
      <ArrowUpRight className="h-4 w-4 text-content-3 opacity-0 transition-all duration-200 group-hover:translate-x-0.5 group-hover:opacity-100" />
    </button>
  );

  return (
    <Panel data-enter className="flex flex-col p-2.5">
      {row(<Video strokeWidth={1.9} />, starting ? "Opening a room…" : "Start instant meeting", workspace ? `In ${workspace.name}` : "Personal · straight to the room", () => startNow(), "signal", starting)}
      {row(<CalendarPlus strokeWidth={1.8} />, "Schedule a meeting", "Pick a time and share the link", openSchedule)}
      {row(<DoorOpen strokeWidth={1.8} />, "Your room", "Your permanent link", () => router.push("/personal-room"))}
      <form onSubmit={join} className="mt-auto flex items-center gap-2 rounded-full bg-sunken py-1.5 pl-4 pr-1.5 ring-1 ring-inset ring-hairline focus-within:ring-signal/60">
        <Link2 className="h-4 w-4 shrink-0 text-content-3" strokeWidth={1.8} />
        <input
          value={link}
          onChange={(e) => {
            setLink(e.target.value);
            setBad(false);
          }}
          placeholder="Paste a meeting link to join"
          aria-label="Meeting link"
          aria-invalid={bad}
          className={cn("min-w-0 flex-1 bg-transparent text-[13px] text-content outline-none placeholder:text-content-3", bad && "text-danger")}
        />
        <button type="submit" disabled={!link.trim()} className="h-8 shrink-0 rounded-full bg-content px-3.5 text-[12px] font-bold text-canvas disabled:opacity-30">
          Join
        </button>
      </form>
    </Panel>
  );
}

/* ——————————————————————— today ——————————————————————— */

function Today({ meetings, now }: { meetings: MyMeeting[]; now: Date }) {
  const [day, setDay] = useState(() => startOfDay(now));
  const week = Array.from({ length: 7 }, (_, i) => {
    const d = startOfDay(now);
    d.setDate(d.getDate() - ((d.getDay() + 6) % 7) + i); // Monday-first week
    return d;
  });
  const on = (d: Date) =>
    meetings
      .filter((m) => {
        const at = m.startedAt ?? m.scheduledAt;
        return at && isSameDay(at, d) && deriveMeetingStatus(m) !== "cancelled";
      })
      .sort((a, b) => +new Date(a.startedAt ?? a.scheduledAt!) - +new Date(b.startedAt ?? b.scheduledAt!));
  const list = on(day);
  const isToday = isSameDay(day, now);

  return (
    <Panel data-enter>
      <PanelHeader
        icon={<CalendarDays />}
        title={isToday ? "Today" : day.toLocaleDateString(undefined, { weekday: "long" })}
        subtitle={day.toLocaleDateString(undefined, { day: "numeric", month: "long" })}
        actions={
          <Link href="/meetings" className="text-[12px] font-semibold text-content-3 hover:text-content">
            Calendar
          </Link>
        }
      />
      <div className="grid grid-cols-7 gap-1 px-4">
        {week.map((d) => {
          const sel = isSameDay(d, day);
          const has = on(d).length > 0;
          return (
            <button
              key={d.toISOString()}
              onClick={() => setDay(d)}
              className={cn(
                "flex flex-col items-center gap-1 rounded-2xl py-2 transition-colors",
                sel ? "bg-brand/[0.18] text-content ring-1 ring-inset ring-brand/40" : isSameDay(d, now) ? "bg-tile text-content" : "text-content-2 hover:bg-content/[0.05]"
              )}
            >
              <span className={cn("text-[10.5px] font-semibold", sel ? "text-content-2" : "text-content-3")}>{d.toLocaleDateString(undefined, { weekday: "narrow" })}</span>
              <span className="text-[14px] font-bold">{d.getDate()}</span>
              <span className={cn("h-1 w-1 rounded-full", has ? "bg-brand" : "bg-transparent")} />
            </button>
          );
        })}
      </div>
      <div className="px-3 pb-3 pt-3">
        {list.length === 0 ? (
          <p className="px-2 py-4 text-center text-[12.5px] text-content-3">{isToday ? "Nothing on the schedule today." : "Nothing scheduled this day."}</p>
        ) : (
          <ol className="flex flex-col gap-1.5">
            {list.map((m) => {
              const s = deriveMeetingStatus(m);
              const at = new Date(m.startedAt ?? m.scheduledAt!);
              const past = s === "ended";
              return (
                <li key={m.id}>
                  <Link
                    href={s === "live" ? `/meeting/${m.code ?? m.id}` : `/meetings/${m.id}`}
                    className={cn("flex items-stretch gap-3 rounded-2xl p-2.5 transition-colors hover:bg-content/[0.04]", past && "opacity-60")}
                  >
                    <span className={cn("w-1 shrink-0 rounded-full", s === "live" ? "bg-danger" : past ? "bg-content-3/40" : "bg-brand")} />
                    <span className="w-11 shrink-0 pt-0.5 font-mono text-[12px] font-medium text-content-2">{clock(at)}</span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[13px] font-bold text-content">{m.title}</span>
                      <span className="mt-0.5 flex items-center gap-2 text-[11.5px] text-content-3">
                        {s === "live" ? <StatusDot tone="live">Live</StatusDot> : <span className="truncate">{m.workspaceName ?? "Personal"}</span>}
                        {m.participantCount > 0 && <span>· {m.participantCount} joined</span>}
                      </span>
                    </span>
                  </Link>
                </li>
              );
            })}
          </ol>
        )}
      </div>
    </Panel>
  );
}

function DashboardSkeleton() {
  return (
    <div className="mx-auto flex w-full max-w-[1480px] flex-col gap-5" role="status" aria-label="Loading">
      <div>
        <Skeleton className="h-3 w-40" />
        <Skeleton className="mt-3 h-8 w-72" />
      </div>
      <div className="grid grid-cols-[minmax(0,1fr)] gap-3 xl:grid-cols-[minmax(0,1fr)_368px]">
        <div className="flex flex-col gap-3">
          <div className="grid grid-cols-[minmax(0,1fr)] gap-3 lg:grid-cols-[1.4fr_1fr]">
            <Skeleton className="h-[260px] rounded-panel" />
            <Skeleton className="h-[260px] rounded-panel" />
          </div>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            {[0, 1, 2, 3].map((i) => (
              <Skeleton key={i} className="h-[104px] rounded-panel" />
            ))}
          </div>
          <Skeleton className="h-[300px] rounded-panel" />
        </div>
        <div className="flex flex-col gap-3">
          <Skeleton className="h-[320px] rounded-panel" />
          <Skeleton className="h-[260px] rounded-panel" />
        </div>
      </div>
    </div>
  );
}
