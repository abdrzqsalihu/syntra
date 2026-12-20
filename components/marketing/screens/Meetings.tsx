"use client";

import { ArrowRight, CalendarCheck2, CalendarDays, CalendarPlus, Check, ChevronDown, ChevronLeft, ChevronRight, Clock3, Copy, Link2, Search } from "lucide-react";

import { Panel, Pill, WorkspaceGlyph } from "@/components/ui/bits";
import { cn } from "@/lib/utils";

import { MEETING } from "./demo";

/**
 * The Meetings page (components/meetings/MeetingsLedger.tsx) with the
 * schedule sheet (components/shell/ScheduleSheet.tsx) sliding in over it.
 * `step` walks the real flow: 0 the page, 1 sheet open, 2 day picked,
 * 3 time picked, 4 scheduled -- the sheet's own success state, with the
 * meeting now waiting in the list behind it.
 */

const DAYS = [
  { d: "Today", n: 15 },
  { d: "Wed", n: 16 },
  { d: "Thu", n: 17 },
  { d: "Fri", n: 18 },
  { d: "Sat", n: 19 },
  { d: "Sun", n: 20 },
];
const SLOTS = ["09:00", "09:30", "10:00", "10:30", "11:00", "11:30", "14:00", "16:00"];

export default function MeetingsScreen({ step = 0, compact = false, fill = false }: { step?: number; compact?: boolean; fill?: boolean }) {
  const booked = step >= 4;
  const open = step >= 1;

  return (
    <div className={cn("relative overflow-hidden bg-canvas p-5 text-content sm:p-6", fill && "flex h-full flex-col")} aria-hidden>
      {/* page header */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-[26px] font-bold leading-tight tracking-head">Meetings</p>
          <p className="mt-1 text-[13.5px] text-content-2">{booked ? 4 : 3} upcoming · {booked ? 4 : 3} in the next 7 days</p>
        </div>
        <div className="flex items-center gap-2">
          {!compact && (
            <span className="inline-flex h-10 items-center gap-2 rounded-full bg-tile px-4 text-[13.5px] font-semibold ring-1 ring-inset ring-hairline">
              <Link2 className="h-4 w-4" /> Join with link
            </span>
          )}
          <span className={cn("inline-flex h-10 items-center gap-2 rounded-full bg-signal px-4 text-[13.5px] font-semibold text-signal-on transition-transform duration-200", step === 1 && "scale-[0.97]")}>
            <CalendarPlus className="h-4 w-4" /> Schedule
          </span>
        </div>
      </div>

      {/* toolbar */}
      <div className="mt-5 flex flex-wrap items-center gap-2">
        <div className="inline-flex items-center gap-1 rounded-full bg-sheet p-1 ring-1 ring-inset ring-hairline">
          {[
            ["upcoming", booked ? 4 : 3],
            ["past", 14],
            ["cancelled", 1],
          ].map(([v, n]) => (
            <span key={v} className={cn("flex h-9 items-center gap-2 rounded-full px-4 text-[13px] font-semibold capitalize", v === "upcoming" ? "bg-brand/[0.18] text-content ring-1 ring-inset ring-brand/40" : "text-content-2")}>
              {v}
              <span className={cn("rounded-full px-1.5 text-[11px]", v === "upcoming" ? "bg-brand/25" : "bg-tile text-content-3")}>{n}</span>
            </span>
          ))}
        </div>
        {!compact && (
          <>
            <span className="inline-flex h-9 items-center gap-2 rounded-full bg-tile px-3.5 text-[13px] font-medium ring-1 ring-inset ring-hairline">
              All workspaces <ChevronDown className="h-3.5 w-3.5 text-content-3" />
            </span>
            <span className="ml-auto flex h-10 w-[280px] items-center gap-2 rounded-full bg-sheet px-4 text-[13px] text-content-3 ring-1 ring-inset ring-hairline">
              <Search className="h-4 w-4" /> Filter by title or workspace
            </span>
          </>
        )}
      </div>

      <div className={cn("mt-3 grid gap-3", !compact && "grid-cols-[minmax(0,1fr)_340px]", fill && "min-h-0 flex-1")}>
        {/* the schedule, day by day */}
        <Panel className="min-w-0 overflow-hidden">
          {booked && (
            <Group day="Thursday" date="17 December" count={1}>
              <Row at={MEETING.start} title={MEETING.title} ws={MEETING.workspace} when="in 2 days" fresh />
            </Group>
          )}
          <Group day="Friday" date="18 December" count={1}>
            <Row at="15:30" title="Hiring sync" ws="Personal" when="in 3 days" />
          </Group>
          <Group day="Monday" date="21 December" count={1}>
            <Row at="09:00" title="Weekly planning" ws="Acme Product" when="in 6 days" />
          </Group>
          <Group day="Tuesday" date="22 December" count={1} last>
            <Row at="15:00" title="Onboarding launch check" ws="Acme Product" when="in 7 days" />
          </Group>
        </Panel>

        {!compact && (
          <div className="flex flex-col gap-3">
            <MonthCalendar selected={booked ? 17 : null} marks={booked ? [17, 18, 21, 22] : [18, 21, 22]} />
            <Panel className="p-5">
              <p className="text-[13.5px] font-bold">Have people join you anytime</p>
              <p className="mt-1 text-[12.5px] leading-relaxed text-content-3">Your room has a permanent link, so you can skip scheduling for quick conversations.</p>
              <span className="mt-4 inline-flex h-8 items-center gap-2 rounded-full bg-tile px-3.5 text-[12.5px] font-semibold ring-1 ring-inset ring-hairline">
                Open your room <ArrowRight className="h-4 w-4" />
              </span>
            </Panel>
          </div>
        )}
      </div>

      {/* the sheet */}
      <div className={cn("absolute inset-0 bg-canvas/60 transition-opacity duration-500", open ? "opacity-100" : "opacity-0")} />
      <div
        className={cn(
          "absolute bottom-3 right-3 top-3 flex w-[min(440px,calc(100%-24px))] flex-col overflow-hidden rounded-panel border border-hairline bg-sheet transition-transform duration-700",
          open ? "translate-x-0" : "translate-x-[calc(100%+24px)]"
        )}
        style={{ transitionTimingFunction: "cubic-bezier(0.32,0.72,0,1)" }}
      >
        {booked ? (
          <div className="mk-arrive flex flex-1 flex-col">
            <div className="flex flex-col items-center px-6 pb-6 pt-14 text-center">
              <span className="grid h-16 w-16 place-items-center rounded-full bg-ok/15 text-ok">
                <CalendarCheck2 className="h-7 w-7" />
              </span>
              <p className="mt-5 text-[18px] font-bold">Meeting scheduled</p>
              <p className="mt-1.5 text-[13px] text-content-2">
                <span className="font-semibold text-content">{MEETING.title}</span> · Thursday 17 December at {MEETING.start}
              </p>
            </div>
            <div className="mx-6 flex items-center gap-2 rounded-full bg-sunken py-1.5 pl-4 pr-1.5 ring-1 ring-inset ring-hairline">
              <span className="min-w-0 flex-1 truncate font-mono text-[12px] text-content-2">syntra.app/meeting/{MEETING.code}</span>
              <span className="flex h-9 items-center gap-1.5 rounded-full bg-signal px-4 text-[12.5px] font-bold text-signal-on">
                <Copy className="h-3.5 w-3.5" /> Copy
              </span>
            </div>
            <p className="mx-6 mt-3 text-center text-[12.5px] text-content-3">Everyone gets the same link. It&apos;s on your meetings page too.</p>
          </div>
        ) : (
          <>
            <div className="px-6 pb-2 pt-6">
              <span className="grid h-11 w-11 place-items-center rounded-2xl bg-brand text-white">
                <CalendarDays className="h-5 w-5" />
              </span>
              <p className="mt-4 text-[18px] font-bold">Schedule a meeting</p>
              <p className="mt-1 text-[13px] text-content-2">Pick a day and time; everyone gets the same link.</p>
            </div>
            <div className="flex flex-1 flex-col gap-5 px-6 py-4">
              <div>
                <p className="mb-2 text-[12px] font-semibold text-content-2">Title</p>
                <p className="flex h-11 items-center rounded-xl border border-hairline bg-sunken px-3.5 text-[14px]">{MEETING.title}</p>
              </div>
              <div>
                <p className="mb-2 text-[12px] font-semibold text-content-2">Day</p>
                <div className="flex gap-2 overflow-hidden">
                  {DAYS.map((x) => {
                    const sel = step >= 2 && x.n === 17;
                    return (
                      <span key={x.n} className={cn("flex w-[58px] shrink-0 flex-col items-center gap-0.5 rounded-2xl py-2.5 transition-colors duration-300", sel ? "bg-brand/[0.18] ring-1 ring-inset ring-brand/40 text-content" : "bg-sunken ring-1 ring-inset ring-hairline")}>
                        <span className={cn("text-[11px] font-semibold", sel ? "text-content-2" : "text-content-3")}>{x.d}</span>
                        <span className="text-[17px] font-bold">{x.n}</span>
                        <span className={cn("text-[10.5px]", sel ? "text-content-2" : "text-content-3")}>Dec</span>
                      </span>
                    );
                  })}
                </div>
              </div>
              <div>
                <div className="flex items-center justify-between">
                  <p className="mb-2 text-[12px] font-semibold text-content-2">Time</p>
                  <span className="-mt-2.5 flex h-8 items-center gap-1.5 rounded-full bg-sunken px-3 font-mono text-[12px] ring-1 ring-inset ring-hairline">
                    <Clock3 className="h-3.5 w-3.5 text-content-3" /> {step >= 3 ? MEETING.start : "--:--"}
                  </span>
                </div>
                <div className="grid grid-cols-4 gap-2">
                  {SLOTS.map((t) => (
                    <span
                      key={t}
                      className={cn(
                        "flex h-10 items-center justify-center rounded-xl font-mono text-[12.5px] font-medium transition-colors duration-300",
                        step >= 3 && t === MEETING.start ? "bg-content text-canvas" : "bg-sunken text-content-2 ring-1 ring-inset ring-hairline"
                      )}
                    >
                      {t}
                    </span>
                  ))}
                </div>
              </div>
              <div className="mt-auto flex items-center gap-3 rounded-2xl bg-sunken p-4 ring-1 ring-inset ring-hairline">
                <WorkspaceGlyph name={MEETING.workspace} size={36} />
                <div className="min-w-0">
                  <p className="truncate text-[13.5px] font-bold">{MEETING.title}</p>
                  <p className="text-[12.5px] text-content-2">{step >= 3 ? `Thursday 17 December · ${MEETING.start} · in 2 days` : "Pick a day and time"}</p>
                </div>
              </div>
            </div>
            <div className="flex items-center justify-end gap-2 border-t border-hairline px-6 py-4">
              <span className="px-3 text-[13.5px] text-content-2">Cancel</span>
              <span className={cn("inline-flex h-10 items-center gap-2 rounded-full bg-signal px-4 text-[13.5px] font-semibold text-signal-on transition-opacity", step >= 3 ? "opacity-100" : "opacity-40")}>
                <Check className="h-4 w-4" /> Schedule
              </span>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

function Group({ day, date, count, last, children }: { day: string; date: string; count: number; last?: boolean; children: React.ReactNode }) {
  return (
    <section className={cn(!last && "border-b border-hairline")}>
      <header className="flex items-center gap-2 border-b border-hairline bg-sheet px-5 py-3">
        <p className="text-[13px] font-bold">{day}</p>
        <span className="text-[12px] text-content-3">{date}</span>
        <Pill tone="muted" className="ml-auto">
          {count}
        </Pill>
      </header>
      <ol className="px-2 pb-2">{children}</ol>
    </section>
  );
}

function Row({ at, title, ws, when, fresh }: { at: string; title: string; ws: string; when: string; fresh?: boolean }) {
  return (
    <li className={cn("mt-2 grid grid-cols-[3.25rem_4px_minmax(0,1fr)_auto] items-center gap-x-3.5 rounded-2xl px-3 py-3", fresh && "mk-flash")}>
      <span className="text-right font-mono text-[13px] font-medium">{at}</span>
      <span className="h-10 rounded-full bg-brand" />
      <span className="min-w-0">
        <span className="block truncate text-[14px] font-bold">{title}</span>
        <span className="mt-1 flex items-center gap-2 text-[12px] text-content-3">
          <WorkspaceGlyph name={ws} size={16} />
          <span className="truncate">{ws}</span>
          <span>· {when}</span>
        </span>
      </span>
      <ArrowRight className="h-4 w-4 text-content-3" />
    </li>
  );
}

function MonthCalendar({ selected, marks }: { selected: number | null; marks: number[] }) {
  // December 2026 starts on a Tuesday; Monday-first grid.
  const cells = Array.from({ length: 35 }, (_, i) => i - 0);
  return (
    <Panel>
      <div className="flex items-center gap-3 px-5 pb-3 pt-5">
        <div className="min-w-0 flex-1">
          <p className="text-[15px] font-semibold tracking-head">December 2026</p>
          <p className="text-[12px] text-content-3">Pick a day to filter</p>
        </div>
        <span className="grid h-8 w-8 place-items-center rounded-full text-content-2 ring-1 ring-inset ring-hairline">
          <ChevronLeft className="h-4 w-4" />
        </span>
        <span className="grid h-8 w-8 place-items-center rounded-full text-content-2 ring-1 ring-inset ring-hairline">
          <ChevronRight className="h-4 w-4" />
        </span>
      </div>
      <div className="px-4 pb-4">
        <div className="grid grid-cols-7 pb-1 text-center text-[11px] font-semibold text-content-3">
          {["M", "T", "W", "T", "F", "S", "S"].map((d, i) => (
            <span key={i} className="py-1">
              {d}
            </span>
          ))}
        </div>
        <div className="grid grid-cols-7 gap-0.5">
          {cells.map((i) => {
            const n = i; // 0 = Mon 30 Nov, 1 = Tue 1 Dec
            const day = n === 0 ? 30 : n > 31 ? n - 31 : n;
            const inMonth = n >= 1 && n <= 31;
            const sel = inMonth && selected === day;
            const today = inMonth && day === 15;
            const mark = inMonth && marks.includes(day);
            return (
              <span
                key={i}
                className={cn(
                  "relative flex aspect-square items-center justify-center rounded-full text-[12.5px] font-semibold transition-colors duration-300",
                  sel ? "bg-brand/[0.18] ring-1 ring-inset ring-brand/40 text-content" : today ? "text-content ring-1 ring-inset ring-brand" : inMonth ? "text-content-2" : "text-content-3/50"
                )}
              >
                {day}
                {mark && <span className={cn("absolute bottom-1.5 h-1 w-1 rounded-full", "bg-brand")} />}
              </span>
            );
          })}
        </div>
      </div>
    </Panel>
  );
}
