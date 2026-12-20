"use client";

import { RotateCcw } from "lucide-react";
import { useReducedMotion } from "motion/react";
import { useCallback, useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";

import { Avatar } from "@/components/ui/bits";
import { cn } from "@/lib/utils";

import { DECISIONS, MEETING, NOTES, PEOPLE, TASKS } from "./screens/demo";

/**
 * The hero's object: one meeting's whole life on a single track, in the
 * three stages Syntra covers. Before: it's scheduled, people are invited and
 * the link goes out. During: the room opens, people join, chat, share a
 * screen, note a decision. After: tasks land with their owners, the next
 * meeting is booked, work gets done. Each person's lane tells the same story
 * -- invited, in the call, holding a task.
 *
 * It plays through once on arrival, then hands over: drag, hover or use the
 * arrow keys to move through it. Slider mechanics adapted from React Bits'
 * ChapterRail (its chapters become the three stages), typed lines from its
 * TextType. Same Design review the rest of the page follows.
 */

type StageId = "schedule" | "meet" | "follow";
const STAGES: { id: StageId; n: string; label: string; from: number; to: number; summary: string }[] = [
  { id: "schedule", n: "01", label: "Schedule", from: 0, to: 22, summary: "3 invited · 1 link" },
  { id: "meet", n: "02", label: "Meet", from: 22, to: 74, summary: "4 joined · 42 min" },
  { id: "follow", n: "03", label: "Follow up", from: 74, to: 100, summary: "3 tasks · next meeting booked" },
];

const OPEN = 10 * 60 + 29; // Maya opens the room
const LEN = 11 * 60 + 12 - OPEN;
/** A minute of the call, placed inside the Meet stage. */
const live = (hhmm: string) => {
  const [h, m] = hhmm.split(":").map(Number);
  return 22 + ((h * 60 + m - OPEN) / LEN) * 52;
};

type Kind = "event" | "note" | "decision" | "task";
type Moment = { x: number; stage: StageId; kind: Kind; text: string; meta: string };

const MOMENTS: Moment[] = [
  { x: 3, stage: "schedule", kind: "event", text: `Scheduled for ${MEETING.day} at ${MEETING.start}`, meta: "Maya Chen · Tue 15 Dec" },
  { x: 9, stage: "schedule", kind: "event", text: "Daniel, Priya and Sam invited", meta: "Tue 15 Dec" },
  { x: 14, stage: "schedule", kind: "event", text: `One link for everyone: syntra.app/meeting/${MEETING.code}`, meta: "Tue 15 Dec" },
  { x: 19.5, stage: "schedule", kind: "event", text: `Reminder: ${MEETING.title} starts in 10 minutes`, meta: "Thu 17 Dec · 10:20" },
  { x: live("10:29"), stage: "meet", kind: "event", text: "Maya opened the room", meta: "10:29" },
  { x: live("10:36"), stage: "meet", kind: "note", text: `Note: ${NOTES[0].body}`, meta: `${NOTES[0].who} · 10:36` },
  { x: live("10:38"), stage: "meet", kind: "event", text: "Sam asked to join and was let in", meta: "10:38" },
  { x: live("10:39"), stage: "meet", kind: "event", text: "Daniel in chat: Dropping the funnel link in a sec.", meta: "10:39" },
  { x: live("10:41"), stage: "meet", kind: "event", text: "Daniel shared his screen", meta: "10:41" },
  { x: live("10:47"), stage: "meet", kind: "decision", text: `Decision: ${DECISIONS[0].body}`, meta: `${DECISIONS[0].who} · 10:47` },
  { x: 77, stage: "follow", kind: "event", text: "Recording saved to the library", meta: "Thu 17 Dec · 11:14" },
  { x: 82, stage: "follow", kind: "task", text: `${TASKS.length} tasks assigned, each with a due date`, meta: "Thu 17 Dec" },
  { x: 88, stage: "follow", kind: "event", text: "Next: Onboarding launch check, Tue 22 Dec at 15:00", meta: MEETING.workspace },
  { x: 95, stage: "follow", kind: "task", text: `Daniel completed “${TASKS[1].title}”`, meta: "Fri 18 Dec" },
];

// Per person: invited (or, for the host, scheduled), in the call, and the task they took away.
const TASK_OF: Record<string, number> = { "Priya Shah": 0, "Daniel Kim": 1, "Maya Chen": 2 };
const LANES = PEOPLE.map((p) => ({
  ...p,
  invited: p.name === "Maya Chen" ? 3 : 9,
  from: live(p.joined),
  to: live(p.left),
  task: p.name in TASK_OF ? TASK_OF[p.name] : null,
  done: p.name === "Daniel Kim" ? 95 : null,
}));

const stageAt = (t: number) => (t < 22 ? STAGES[0] : t < 74 ? STAGES[1] : STAGES[2]);
const PLAY_MS = 13000;

function Mark({ kind, past }: { kind: Kind; past: boolean }) {
  return (
    <span
      className={cn(
        "block h-2 w-2 transition-[opacity,transform] duration-300",
        past ? "scale-100 opacity-100" : "scale-75 opacity-35",
        kind === "event" && "rounded-full bg-content-2",
        kind === "note" && "rounded-full bg-brand",
        kind === "decision" && "rotate-45 rounded-[1px] bg-gold",
        kind === "task" && "rounded-[2px] border-[1.5px] border-content-2"
      )}
    />
  );
}

/** Types a line in, the way it was written. */
function Typed({ text, instant }: { text: string; instant: boolean }) {
  const [n, setN] = useState(instant ? text.length : 0);
  useEffect(() => {
    if (instant) return setN(text.length);
    setN(0);
    let raf = 0;
    const t0 = performance.now();
    const run = (now: number) => {
      const k = Math.min(text.length, Math.ceil(((now - t0) / 480) * text.length));
      setN(k);
      if (k < text.length) raf = requestAnimationFrame(run);
    };
    raf = requestAnimationFrame(run);
    return () => cancelAnimationFrame(raf);
  }, [text, instant]);
  return (
    <>
      <span>{text.slice(0, n)}</span>
      <span className="text-transparent">{text.slice(n)}</span>
    </>
  );
}

export default function MeetingTimeline({ className }: { className?: string }) {
  const reduce = useReducedMotion();
  const [t, setT] = useState(reduce ? 100 : 0);
  const [scrubbing, setScrubbing] = useState(false);
  const playing = useRef(false);
  const raf = useRef(0);
  const track = useRef<HTMLDivElement>(null);
  const drag = useRef<number | null>(null);

  const play = useCallback(
    (from: number) => {
      cancelAnimationFrame(raf.current);
      if (reduce) return setT(100);
      playing.current = true;
      const t0 = performance.now() - (from / 100) * PLAY_MS;
      const run = (now: number) => {
        if (!playing.current) return;
        const next = Math.min(100, ((now - t0) / PLAY_MS) * 100);
        setT(next);
        if (next < 100) raf.current = requestAnimationFrame(run);
        else playing.current = false;
      };
      raf.current = requestAnimationFrame(run);
    },
    [reduce]
  );
  const stop = () => {
    playing.current = false;
    cancelAnimationFrame(raf.current);
  };

  useEffect(() => {
    if (reduce) return;
    const id = window.setTimeout(() => play(0), 900);
    return () => (window.clearTimeout(id), stop());
  }, [play, reduce]);

  const at = (e: PointerEvent) => {
    const r = track.current!.getBoundingClientRect();
    return Math.min(100, Math.max(0, ((e.clientX - r.left) / r.width) * 100));
  };
  const onMove = (e: PointerEvent<HTMLDivElement>) => {
    if (e.pointerType === "touch" && drag.current !== e.pointerId) return;
    stop();
    setScrubbing(true);
    setT(at(e));
  };
  const onDown = (e: PointerEvent<HTMLDivElement>) => {
    if (!e.isPrimary || e.button !== 0) return;
    drag.current = e.pointerId;
    e.currentTarget.setPointerCapture(e.pointerId);
    stop();
    setScrubbing(true);
    setT(at(e));
  };
  const onUp = (e: PointerEvent<HTMLDivElement>) => {
    if (drag.current === e.pointerId) drag.current = null;
    if (e.pointerType !== "mouse") setScrubbing(false);
  };
  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    // Arrows step between moments; Page keys jump between stages.
    const xs = [0, ...MOMENTS.map((m) => m.x), 100];
    let next: number | null = null;
    if (e.key === "ArrowRight" || e.key === "ArrowUp") next = xs.find((x) => x > t + 0.01) ?? 100;
    if (e.key === "ArrowLeft" || e.key === "ArrowDown") next = [...xs].reverse().find((x) => x < t - 0.01) ?? 0;
    if (e.key === "PageUp") next = STAGES.find((s) => s.from > t + 0.01)?.from ?? 100;
    if (e.key === "PageDown") next = [...STAGES].reverse().find((s) => s.from < t - 0.01)?.from ?? 0;
    if (e.key === "Home") next = 0;
    if (e.key === "End") next = 100;
    if (next === null) return;
    e.preventDefault();
    stop();
    setT(next);
  };

  const stage = stageAt(t);
  const finished = t >= 99.99;
  const present = LANES.filter((l) => t >= l.from && t <= l.to).length;
  const status =
    stage.id === "schedule" ? `Scheduled · ${MEETING.day}, ${MEETING.start}` : stage.id === "meet" ? `Live · ${present} in the call` : `Ended · ${t >= 95 ? 2 : 3} tasks open`;

  return (
    <div className={cn("w-full text-left", className)}>
      <div className="flex items-center justify-between gap-3 px-1 pb-3">
        <p className="min-w-0 truncate text-[13px] text-content-3">
          <span className="font-semibold text-content">{MEETING.title}</span>
          <span className="hidden sm:inline"> · {MEETING.workspace}</span>
        </p>
        <span className="flex shrink-0 items-center gap-2">
          <span
            className={cn(
              "inline-flex h-7 items-center gap-1.5 rounded-full px-2.5 text-[11.5px] font-medium ring-1 ring-inset transition-colors",
              stage.id === "meet" ? "text-content ring-brand/40" : "text-content-2 ring-[rgb(var(--mk-line)/0.12)]"
            )}
          >
            <span className={cn("h-1.5 w-1.5 rounded-full", stage.id === "meet" ? "animate-pulse bg-ok" : stage.id === "schedule" ? "bg-brand" : "bg-content-3")} />
            {status}
          </span>
          <button
            type="button"
            onClick={() => (setScrubbing(false), play(0))}
            aria-label="Replay the meeting"
            className={cn(
              "grid h-7 w-7 place-items-center rounded-full text-content-2 ring-1 ring-inset ring-[rgb(var(--mk-line)/0.12)] transition-[opacity,background-color,transform] duration-300 hover:bg-[rgb(var(--mk-line)/0.05)] hover:text-content active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/60",
              finished || scrubbing ? "opacity-100" : "pointer-events-none opacity-0"
            )}
          >
            <RotateCcw className="h-3.5 w-3.5" />
          </button>
        </span>
      </div>

      <div className="rounded-[18px] border border-[rgb(var(--mk-line)/0.09)] bg-[rgb(var(--mk-panel)/0.4)] backdrop-blur-[2px]">
        <div className="relative grid grid-cols-[30px_minmax(0,1fr)] gap-x-3 px-3 pb-3 pt-3 sm:grid-cols-[116px_minmax(0,1fr)] sm:px-5 sm:pb-4 sm:pt-4">
          {/* the three stages, as the track's chapters */}
          <span />
          <div className="relative h-5 text-[11px] font-medium">
            {STAGES.map((s) => (
              <span
                key={s.id}
                className={cn("absolute flex items-baseline gap-1.5 whitespace-nowrap pl-1.5 transition-colors", stage.id === s.id ? "text-content" : "text-content-3")}
                style={{ left: `${s.from}%` }}
              >
                <span className="mk-meta text-[10.5px] text-content-3">{s.n}</span>
                <span className={cn(s.id !== stage.id && "hidden sm:inline")}>{s.label}</span>
              </span>
            ))}
          </div>

          <span className="flex h-6 items-center text-[11.5px] font-medium text-content-3">
            <span className="hidden sm:inline">The meeting</span>
          </span>
          <div className="relative h-6">
            {MOMENTS.map((m) => (
              <span key={m.x + m.text} className="absolute top-1/2 -translate-x-1/2 -translate-y-1/2" style={{ left: `${m.x}%` }}>
                <Mark kind={m.kind} past={m.x <= t} />
              </span>
            ))}
          </div>

          {LANES.map((l) => {
            const here = t >= l.from && t <= l.to;
            const shown = t >= l.invited;
            return (
              <div key={l.name} className="contents">
                <span className="flex h-7 items-center gap-2 text-[12.5px]">
                  <Avatar name={l.name} size={20} className={cn("transition-opacity duration-300", !shown && "opacity-40")} />
                  <span className={cn("hidden truncate transition-colors sm:inline", here ? "text-content" : "text-content-3")}>{l.name}</span>
                </span>
                <div className="relative flex h-7 items-center">
                  {/* invited */}
                  <span className={cn("absolute h-2 w-2 -translate-x-1/2 rounded-full border-[1.5px] border-brand transition-opacity duration-300", shown ? "opacity-100" : "opacity-30")} style={{ left: `${l.invited}%` }} />
                  {/* in the call */}
                  <span className="absolute h-[6px] rounded-full bg-brand/15" style={{ left: `${l.from}%`, width: `${l.to - l.from}%` }} />
                  <span className="absolute h-[6px] rounded-full bg-brand/70" style={{ left: `${l.from}%`, width: `${Math.max(0, Math.min(t, l.to) - l.from)}%` }} />
                  {/* the task they took away */}
                  {l.task !== null && (
                    <span
                      className={cn(
                        "absolute h-2.5 w-2.5 -translate-x-1/2 rounded-[3px] border-[1.5px] transition-[opacity,background-color,border-color] duration-300",
                        l.done !== null && t >= l.done ? "border-ok bg-ok" : "border-content-2",
                        t >= 82 ? "opacity-100" : "opacity-30"
                      )}
                      style={{ left: "82%" }}
                      title={TASKS[l.task].title}
                    />
                  )}
                </div>
              </div>
            );
          })}

          {/* stage boundaries */}
          <div aria-hidden className="pointer-events-none absolute bottom-3 left-[54px] right-3 top-3 sm:bottom-4 sm:left-[148px] sm:right-5 sm:top-4">
            {STAGES.slice(1).map((s) => (
              <span key={s.id} className="absolute inset-y-0 w-px bg-[rgb(var(--mk-line)/0.08)]" style={{ left: `${s.from}%` }} />
            ))}
          </div>

          {/* the scrub surface, exactly over the track, carrying the playhead */}
          <div
            ref={track}
            role="slider"
            tabIndex={0}
            aria-label="Move through the meeting"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.round(t)}
            aria-valuetext={`${stage.label}: ${MOMENTS.filter((m) => m.x <= t).slice(-1)[0]?.text ?? "not started"}`}
            data-cursor="Drag through the meeting"
            data-cursor-drag=""
            className="absolute bottom-3 left-[54px] right-3 top-3 touch-pan-y rounded-[6px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/50 sm:bottom-4 sm:left-[148px] sm:right-5 sm:top-4"
            onPointerMove={onMove}
            onPointerDown={onDown}
            onPointerUp={onUp}
            onPointerLeave={() => {
              if (drag.current !== null) return;
              setScrubbing(false);
              if (!finished && !reduce) play(t);
            }}
            onLostPointerCapture={() => (drag.current = null)}
            onKeyDown={onKey}
          >
            <span className="pointer-events-none absolute inset-y-0 w-px -translate-x-1/2 bg-content/70" style={{ left: `${t}%` }}>
              <span className="absolute -top-0.5 left-1/2 h-2 w-2 -translate-x-1/2 rounded-full bg-content" />
            </span>
          </div>
        </div>

        {/* what each stage has produced so far */}
        <div className="grid border-t border-[rgb(var(--mk-line)/0.08)] sm:grid-cols-3" aria-live="polite">
          {STAGES.map((s, si) => {
            const last = MOMENTS.filter((m) => m.stage === s.id && m.x <= t).slice(-1)[0];
            const reached = t >= s.from;
            return (
              <div
                key={s.id}
                className={cn("min-w-0 px-4 py-3 sm:px-5 sm:py-4", si > 0 && "sm:border-l sm:border-[rgb(var(--mk-line)/0.08)]", stage.id !== s.id && "hidden sm:block")}
              >
                <p className="flex items-center gap-2 text-[12px] font-medium">
                  <span className="mk-meta text-content-3">{s.n}</span>
                  <span className={reached ? "text-content" : "text-content-3"}>{s.label}</span>
                  <span className="ml-auto truncate text-[11.5px] font-normal text-content-3">{reached ? s.summary : ""}</span>
                </p>
                <p className="mt-2 line-clamp-2 min-h-[2.8em] text-[13.5px] leading-[1.4] text-content">
                  {last ? <Typed key={last.text} text={last.text} instant={!!reduce || scrubbing} /> : <span className="text-content-3">Not yet</span>}
                </p>
                <p className="mt-1 text-[11.5px] text-content-3">{last ? last.meta : " "}</p>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
