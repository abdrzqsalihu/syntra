"use client";

import { ArrowLeft, CalendarDays, Check, CheckCircle2, Clapperboard, Clock3, Download, Gavel, ListTodo, Maximize2, MessageSquare, MoreHorizontal, NotebookPen, Pause, Play, Users } from "lucide-react";
import { useEffect, useState } from "react";

import { Avatar, AvatarStack, Panel, PanelHeader, Pill, WorkspaceGlyph } from "@/components/ui/bits";
import { cn } from "@/lib/utils";

import { CHAT, DECISIONS, HOST, MEETING, NOTES, PEOPLE, TASKS } from "./demo";

/**
 * The meeting page after the call (components/record/MeetingRecord.tsx):
 * back button, status and workspace, title; the recording in the player's
 * own chrome; the notes-visibility chip over the Decisions / Notes / Tasks
 * tabs; and on the right Participants, Chat and the meeting's details.
 * Tabs switch, the recording plays, tasks tick off -- all locally.
 */

export type RecordTab = "decisions" | "notes" | "tasks";
const DURATION = 42 * 60 + 16;
const tc = (s: number) => `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(Math.floor(s % 60)).padStart(2, "0")}`;

export default function RecordScreen({
  compact = false,
  tab: controlled,
  onTab,
  interactive = true,
  fill = false,
}: {
  compact?: boolean;
  tab?: RecordTab;
  onTab?: (t: RecordTab) => void;
  interactive?: boolean;
  /** Fit the frame's height (the story window): the player keeps a modest fixed height, the record takes the rest, the chat gives way first. */
  fill?: boolean;
}) {
  const [own, setOwn] = useState<RecordTab>("decisions");
  const tab = controlled ?? own;
  const setTab = (t: RecordTab) => (onTab ? onTab(t) : setOwn(t));
  const [playing, setPlaying] = useState(false);
  const [pos, setPos] = useState(17 * 60 + 12);
  const [done, setDone] = useState<Record<number, boolean>>({});

  useEffect(() => {
    if (!playing) return;
    const t = setInterval(() => setPos((p) => (p + 1 >= DURATION ? 0 : p + 1)), 1000);
    return () => clearInterval(t);
  }, [playing]);

  const open = TASKS.length - Object.values(done).filter(Boolean).length;
  const tabs = [
    { id: "decisions" as const, label: "Decisions", count: DECISIONS.length, icon: Gavel },
    { id: "notes" as const, label: "Notes", count: NOTES.length, icon: NotebookPen },
    { id: "tasks" as const, label: "Tasks", count: open, icon: ListTodo },
  ];
  const t = interactive ? 0 : -1;

  return (
    <div className={cn("flex flex-col bg-canvas p-5 text-content sm:p-6", fill ? "h-full gap-4" : "min-h-full gap-5")}>
      {/* header */}
      <header className="flex items-center gap-4">
        <span className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-sheet text-content-2 ring-1 ring-inset ring-hairline" aria-hidden>
          <ArrowLeft className="h-[18px] w-[18px]" />
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <Pill tone="ok">Ended</Pill>
            <span className="flex items-center gap-1.5 truncate text-[12px] font-semibold text-content-3">
              <WorkspaceGlyph name={MEETING.workspace} size={16} /> {MEETING.workspace}
            </span>
          </div>
          <p className="mt-1.5 truncate text-[24px] font-bold leading-tight tracking-head sm:text-[26px]">{MEETING.title}</p>
        </div>
        <span className="grid h-11 w-11 place-items-center rounded-full bg-sheet text-content-2 ring-1 ring-inset ring-hairline" aria-hidden>
          <MoreHorizontal className="h-[18px] w-[18px]" />
        </span>
      </header>

      <div className={cn("grid gap-3", !compact && "grid-cols-[minmax(0,1fr)_380px]", fill && "min-h-0 flex-1 grid-rows-[minmax(0,1fr)]")}>
        <div className={cn("flex min-w-0 flex-col gap-3", fill && "min-h-0")}>
          {/* the recording, in the player's chrome */}
          <Panel className={cn("p-2", fill && "shrink-0")}>
            <div className={cn("surface-studio group/player relative overflow-hidden rounded-[18px] bg-sunken", fill && "h-[260px]")}>
              <button
                type="button"
                tabIndex={t}
                onClick={() => setPlaying((p) => !p)}
                aria-label={playing ? "Pause the recording (demo)" : "Play the recording (demo)"}
                className={cn("relative grid w-full place-items-center focus-visible:outline-none", fill ? "h-full" : "aspect-video")}
                style={{ background: "radial-gradient(120% 90% at 50% 40%, rgb(var(--sy-float)) 0%, rgb(var(--sy-tile)) 60%, rgb(var(--sy-sheet)) 100%)" }}
              >
                {/* a still of the call: the speaker layout as it was recorded */}
                <span className="absolute inset-0 grid grid-cols-[minmax(0,1fr)_22%] gap-1.5 p-1.5" aria-hidden>
                  <span className="relative grid place-items-center overflow-hidden rounded-[10px] bg-sheet/60 ring-1 ring-inset ring-white/5">
                    <Avatar name={PEOPLE[playing ? Math.floor(pos / 9) % 3 : 0].name} size={compact ? 52 : 76} className="ring-1 ring-white/10" />
                    <span className="absolute left-2 top-2 rounded-full bg-black/50 px-2 py-0.5 text-[10.5px] font-medium text-white/90">
                      {PEOPLE[playing ? Math.floor(pos / 9) % 3 : 0].name}
                    </span>
                  </span>
                  <span className="grid grid-rows-3 gap-1.5">
                    {PEOPLE.filter((p) => p.name !== PEOPLE[playing ? Math.floor(pos / 9) % 3 : 0].name)
                      .slice(0, 3)
                      .map((p) => (
                        <span key={p.name} className="grid place-items-center rounded-[8px] bg-sheet/60 ring-1 ring-inset ring-white/5">
                          <Avatar name={p.name} size={compact ? 20 : 28} />
                        </span>
                      ))}
                  </span>
                </span>
                <span
                  className={cn(
                    "absolute left-1/2 top-1/2 grid h-[72px] w-[72px] -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full border border-white/25 bg-black/30 text-white transition-[opacity,background-color,border-color] duration-300 hover:border-white/60 hover:bg-black/45",
                    playing ? "opacity-0" : "opacity-100"
                  )}
                >
                  <Play className="ml-1 h-6 w-6" fill="currentColor" strokeWidth={0} />
                </span>
              </button>
              <div className="pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/75 via-black/30 to-transparent px-4 pb-3 pt-10 text-white">
                <div className="relative h-px w-full bg-white/25">
                  <div className="absolute inset-y-0 left-0 bg-brand transition-[width] duration-1000 ease-linear" style={{ width: `${(pos / DURATION) * 100}%` }} />
                </div>
                <div className="mt-2.5 flex items-center gap-3">
                  {playing ? <Pause className="h-4 w-4" fill="currentColor" strokeWidth={0} /> : <Play className="h-4 w-4" fill="currentColor" strokeWidth={0} />}
                  <span className="tnum font-mono text-[11px] text-white/85">
                    {tc(pos)} <span className="text-white/45">/ {tc(DURATION)}</span>
                  </span>
                  <span className="ml-auto font-mono text-[11px] text-white/80">1×</span>
                  <Download className="h-4 w-4 text-white/80" />
                  <Maximize2 className="h-4 w-4 text-white/80" />
                </div>
              </div>
            </div>
          </Panel>

          {/* decisions, notes, tasks */}
          <Panel className={cn("p-2", fill && "flex min-h-0 flex-1 flex-col")}>
            <div className="flex flex-wrap items-center justify-between gap-2 px-2 pb-2.5 pt-1">
              <span className="text-[12px] font-semibold text-content-3">Notes and decisions are visible to</span>
              <span className="inline-flex h-8 items-center gap-1.5 rounded-full px-3 text-[12px] font-semibold text-content-2 ring-1 ring-inset ring-hairline">
                <Users className="h-3.5 w-3.5" /> Everyone in this meeting
              </span>
            </div>
            <div className="grid grid-cols-3 gap-1.5 rounded-[18px] bg-sunken p-1.5" role="tablist" aria-label="Meeting record (demo)">
              {tabs.map((x) => (
                <button
                  key={x.id}
                  type="button"
                  role="tab"
                  tabIndex={t}
                  aria-selected={tab === x.id}
                  onClick={() => setTab(x.id)}
                  className={cn(
                    "flex h-11 items-center justify-center gap-2 rounded-[14px] text-[13.5px] font-bold transition-colors duration-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/60",
                    tab === x.id ? "bg-brand/[0.18] text-content ring-1 ring-inset ring-brand/40" : "text-content-2 hover:bg-content/[0.04] hover:text-content"
                  )}
                >
                  <x.icon className="h-4 w-4" />
                  <span className={cn(compact && "hidden sm:inline")}>{x.label}</span>
                  {x.count > 0 && <span className={cn("rounded-full px-1.5 text-[11px]", tab === x.id ? "bg-brand/25" : "bg-tile text-content-3")}>{x.count}</span>}
                </button>
              ))}
            </div>

            <div key={tab} className={cn("mk-arrive px-3 pb-3 pt-4", fill ? "min-h-0 flex-1 overflow-hidden" : "min-h-[236px]")} role="tabpanel">
              {tab === "decisions" && (
                <ol className="flex flex-col gap-2">
                  {DECISIONS.map((d, i) => (
                    <li key={d.at} className={cn("flex gap-3 rounded-2xl bg-sunken ring-1 ring-inset ring-hairline", fill ? "p-3.5" : "p-4")}>
                      <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-gold font-mono text-[12px] font-bold text-gold-on">{i + 1}</span>
                      <div className="min-w-0 flex-1">
                        <p className="text-[14.5px] font-semibold leading-relaxed">{d.body}</p>
                        <p className="mt-1.5 text-[12px] text-content-3">
                          {d.who} · {d.at}
                        </p>
                      </div>
                    </li>
                  ))}
                </ol>
              )}
              {tab === "notes" && (
                <ol className="flex flex-col">
                  {NOTES.map((n) => (
                    <li key={n.at} className={cn("flex gap-3 rounded-2xl px-2", fill ? "py-2.5" : "py-3")}>
                      <Avatar name={n.who} size={32} />
                      <div className="min-w-0 flex-1">
                        <p className="flex items-center gap-2 text-[12.5px]">
                          <span className="font-bold">{n.who}</span>
                          <span className="h-1 w-1 rounded-full bg-content-3" />
                          <span className="font-mono text-[11.5px] text-content-3">{n.at}</span>
                        </p>
                        <p className="mt-1 text-[13.5px] leading-relaxed text-content-2">{n.body}</p>
                      </div>
                    </li>
                  ))}
                </ol>
              )}
              {tab === "tasks" && (
                <ul className="flex flex-col">
                  {TASKS.map((x, i) => (
                    <li key={x.title}>
                      <button
                        type="button"
                        tabIndex={t}
                        onClick={() => setDone((d) => ({ ...d, [i]: !d[i] }))}
                        aria-pressed={!!done[i]}
                        className="flex w-full items-center gap-3 rounded-2xl px-2 py-3 text-left transition-colors hover:bg-content/[0.03] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/60"
                      >
                        <span className={cn("grid h-5 w-5 shrink-0 place-items-center rounded-full border-[1.5px] transition-colors duration-200", done[i] ? "border-brand bg-brand text-white" : "border-content-3")}>
                          {done[i] && <Check className="h-3 w-3" />}
                        </span>
                        <span className={cn("min-w-0 flex-1 truncate text-[13.5px] font-semibold transition-colors", done[i] ? "text-content-3 line-through" : "text-content")}>{x.title}</span>
                        {!compact && (
                          <span className="flex items-center gap-1.5 text-[12px] font-semibold text-content-2">
                            <Avatar name={x.who} size={22} />
                            {x.who}
                          </span>
                        )}
                        <Pill>{x.due}</Pill>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </Panel>
        </div>

        {!compact && (
          <div className={cn("flex min-w-0 flex-col gap-3", fill && "min-h-0")} aria-hidden>
            <Panel className={cn(fill && "shrink-0")}>
              <PanelHeader icon={<Users />} title="Participants" subtitle={`${PEOPLE.length} joined`} />
              <ul className="px-2 pb-3">
                {PEOPLE.map((p) => (
                  <li key={p.name} className={cn("flex items-center gap-3 rounded-2xl px-3", fill ? "py-2" : "py-2.5")}>
                    <Avatar name={p.name} size={38} />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-[13.5px] font-bold">
                        {p.name}
                        {p.name === HOST && <span className="ml-1.5 text-[11px] font-semibold text-content-3">Host</span>}
                      </p>
                      <p className="truncate text-[12px] text-content-3">
                        {p.joined} – {p.left}
                      </p>
                    </div>
                    <Pill tone="muted">{p.span}</Pill>
                  </li>
                ))}
              </ul>
            </Panel>
            <Panel className={cn(fill && "min-h-0 flex-1 overflow-hidden")}>
              <PanelHeader icon={<MessageSquare />} title="Chat" subtitle={`${CHAT.length} messages`} />
              <ol className={cn("flex flex-col px-5", fill ? "gap-2 pb-4" : "gap-3 pb-5")}>
                {CHAT.map((m) => (
                  <li key={m.at} className="flex gap-2.5">
                    <Avatar name={m.who} size={28} />
                    <div className="min-w-0">
                      <p className="text-[11.5px] text-content-3">
                        <span className="font-semibold text-content-2">{m.who}</span> · {m.at}
                      </p>
                      <p className="mt-1 w-fit rounded-2xl rounded-tl-md bg-sunken px-3.5 py-2 text-[13px] leading-relaxed ring-1 ring-inset ring-hairline">{m.body}</p>
                    </div>
                  </li>
                ))}
              </ol>
            </Panel>
            <Panel className={cn(fill ? "shrink-0 p-4" : "p-5")}>
              <dl className="grid grid-cols-2 gap-4 text-[12.5px]">
                {[
                  { icon: CalendarDays, k: "Date", v: "Thursday 17 December" },
                  { icon: Clock3, k: "Length", v: "42 min" },
                  { icon: Clapperboard, k: "Recordings", v: "1" },
                  { icon: CheckCircle2, k: "Open tasks", v: String(open) },
                ].map((r) => (
                  <div key={r.k} className="flex gap-2.5">
                    <r.icon className="mt-0.5 h-4 w-4 shrink-0 text-content-3" />
                    <div className="min-w-0">
                      <dt className="text-content-3">{r.k}</dt>
                      <dd className="mt-0.5 truncate font-bold">{r.v}</dd>
                    </div>
                  </div>
                ))}
              </dl>
            </Panel>
          </div>
        )}
      </div>
      {compact && (
        <span className="flex items-center gap-2 text-[12px] text-content-3" aria-hidden>
          <AvatarStack people={PEOPLE.map((p) => ({ name: p.name }))} size={22} /> {PEOPLE.length} joined · 42 min
        </span>
      )}
    </div>
  );
}
