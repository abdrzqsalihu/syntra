"use client";

import { ArrowRight, CalendarPlus, ChevronLeft, ChevronRight, Copy, Link2, Search, Users, Video, X } from "lucide-react";
import Link from "next/link";
import { useLayoutEffect, useMemo, useRef, useState } from "react";

import type { MyMeeting } from "@/actions/library.actions";
import PageSkeleton from "@/components/paper/PageSkeleton";
import { WorkspaceGlyph } from "@/components/ui/bits";
import { useShell } from "@/components/shell/ShellProvider";
import { Empty, PageHeader, Panel, PanelHeader, Pill, StatusDot } from "@/components/ui/bits";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectSeparator, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Hint } from "@/components/ui/tooltip";
import { useToast } from "@/hooks/use-toast";
import { clock, dayWord, isSameDay, meetingUrl, span, startOfDay } from "@/lib/format";
import { deriveMeetingStatus, meetingActivityTimestamp } from "@/lib/meeting-status";
import { dur, ease, gsap, prefersReducedMotion, useEntrance } from "@/lib/motion";
import { useNow } from "@/lib/useNow";
import { cn } from "@/lib/utils";

type View = "upcoming" | "past" | "cancelled";
const EVERYWHERE = "__all";
const PERSONAL = "__personal";

function anchor(m: MyMeeting, view: View): Date {
  if (view === "upcoming") return new Date(m.startedAt ?? m.scheduledAt ?? m.createdAt);
  return new Date(meetingActivityTimestamp({ ...m, createdAt: new Date(m.createdAt) }));
}

function inView(m: MyMeeting, view: View) {
  const s = deriveMeetingStatus(m);
  return view === "upcoming" ? s === "scheduled" || s === "live" : view === "past" ? s === "ended" : s === "cancelled";
}

/**
 * Meetings: a schedule, not a table. Days stack in one panel with the time
 * in a mono column and a coloured rail per row (Soft Violet upcoming, red live,
 * grey done); a month calendar on the right doubles as a day filter.
 */
export default function MeetingsLedger({
  meetings,
  failed,
  initialView,
  initialWhere,
}: {
  meetings: MyMeeting[];
  failed: boolean;
  initialView: "upcoming" | "past";
  initialWhere: string | null;
}) {
  const { workspaces, openSchedule, openJoin } = useShell();
  const now = useNow(30_000);
  const [view, setView] = useState<View>(initialView);
  const [where, setWhere] = useState<string>(initialWhere ?? EVERYWHERE);
  const [find, setFind] = useState("");
  const [day, setDay] = useState<Date | null>(null);
  const list = useRef<HTMLDivElement>(null);
  const scope = useEntrance<HTMLDivElement>([!!now]);

  const scoped = useMemo(
    () =>
      meetings.filter((m) => {
        if (where === PERSONAL && m.workspaceId) return false;
        if (where !== EVERYWHERE && where !== PERSONAL && m.workspaceId !== where) return false;
        return true;
      }),
    [meetings, where]
  );

  const rows = useMemo(() => {
    const q = find.trim().toLowerCase();
    return scoped
      .filter((m) => {
        if (day) {
          const at = m.startedAt ?? m.scheduledAt ?? m.createdAt;
          if (!isSameDay(at, day)) return false;
          return deriveMeetingStatus(m) === "cancelled" ? view === "cancelled" : true;
        }
        if (!inView(m, view)) return false;
        if (q && !m.title.toLowerCase().includes(q) && !(m.workspaceName ?? "").toLowerCase().includes(q)) return false;
        return true;
      })
      .sort((a, b) => {
        const la = deriveMeetingStatus(a) === "live" ? 0 : 1;
        const lb = deriveMeetingStatus(b) === "live" ? 0 : 1;
        if (la !== lb) return la - lb;
        const d = anchor(a, view).getTime() - anchor(b, view).getTime();
        return view === "upcoming" || day ? d : -d;
      });
  }, [scoped, view, find, day]);

  const groups = useMemo(() => {
    const out: { key: string; day: Date; items: MyMeeting[] }[] = [];
    for (const m of rows) {
      const d = startOfDay(anchor(m, day ? "upcoming" : view));
      const key = d.toISOString();
      const last = out[out.length - 1];
      if (last && last.key === key) last.items.push(m);
      else out.push({ key, day: d, items: [m] });
    }
    return out;
  }, [rows, view, day]);

  const counts = useMemo(
    () => ({
      upcoming: scoped.filter((m) => inView(m, "upcoming")).length,
      past: scoped.filter((m) => inView(m, "past")).length,
      cancelled: scoped.filter((m) => inView(m, "cancelled")).length,
    }),
    [scoped]
  );

  // Re-set the rows when the filter changes.
  const first = useRef(true);
  useLayoutEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    if (!list.current || prefersReducedMotion()) return;
    gsap.fromTo(list.current.querySelectorAll("[data-line]"), { autoAlpha: 0, y: 8 }, { autoAlpha: 1, y: 0, duration: dur.md, stagger: 0.02, ease: ease.enter, clearProps: "transform" });
  }, [view, where, day]);

  if (!now) return <PageSkeleton rows={7} wide />;

  const weekCount = scoped.filter((m) => {
    const at = m.scheduledAt ?? m.startedAt;
    if (!at) return false;
    const diff = (+new Date(at) - now.getTime()) / 86_400_000;
    return diff >= 0 && diff < 7 && deriveMeetingStatus(m) === "scheduled";
  }).length;

  return (
    <div ref={scope} className="mx-auto flex w-full max-w-[1480px] flex-col gap-5">
      <PageHeader
        title="Meetings"
        subtitle={`${counts.upcoming} upcoming · ${weekCount} in the next 7 days`}
        actions={
          <>
            <Button variant="soft" onClick={openJoin}>
              <Link2 /> Join with link
            </Button>
            <Button onClick={openSchedule}>
              <CalendarPlus /> Schedule
            </Button>
          </>
        }
      />

      {/* toolbar */}
      <div data-enter className="flex flex-wrap items-center gap-2">
        <div className="inline-flex items-center gap-1 rounded-full bg-sheet p-1 ring-1 ring-inset ring-hairline" role="tablist">
          {(["upcoming", "past", "cancelled"] as View[]).map((v) => (
            <button
              key={v}
              role="tab"
              aria-selected={view === v && !day}
              onClick={() => {
                setView(v);
                setDay(null);
              }}
              className={cn(
                "flex h-9 items-center gap-2 rounded-full px-4 text-[13px] font-semibold capitalize transition-colors",
                view === v && !day ? "bg-brand/[0.18] text-content ring-1 ring-inset ring-brand/40" : "text-content-2 hover:text-content"
              )}
            >
              {v}
              <span className={cn("rounded-full px-1.5 text-[11px]", view === v && !day ? "bg-brand/25" : "bg-tile text-content-3")}>{counts[v]}</span>
            </button>
          ))}
        </div>

        <Select value={where} onValueChange={setWhere}>
          <SelectTrigger variant="inline" aria-label="Workspace">
            <SelectValue>
              {where === EVERYWHERE ? "All workspaces" : where === PERSONAL ? "Personal" : workspaces.find((w) => w.id === where)?.name ?? "Workspace"}
            </SelectValue>
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={EVERYWHERE}>All workspaces</SelectItem>
            <SelectItem value={PERSONAL}>Personal</SelectItem>
            {workspaces.length > 0 && <SelectSeparator />}
            {workspaces.map((w) => (
              <SelectItem key={w.id} value={w.id}>
                {w.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>

        {day && (
          <button onClick={() => setDay(null)} className="flex h-9 items-center gap-1.5 rounded-full bg-brand/15 px-3.5 text-[13px] font-semibold text-content ring-1 ring-inset ring-brand/25">
            {day.toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short" })}
            <X className="h-3.5 w-3.5" />
          </button>
        )}

        <label className="ml-auto flex h-10 w-full items-center gap-2 rounded-full bg-sheet px-4 ring-1 ring-inset ring-hairline focus-within:ring-signal/60 sm:w-[280px]">
          <Search className="h-4 w-4 text-content-3" strokeWidth={1.8} />
          <input value={find} onChange={(e) => setFind(e.target.value)} placeholder="Filter by title or workspace" aria-label="Filter meetings" className="min-w-0 flex-1 bg-transparent text-[13px] text-content outline-none placeholder:text-content-3" />
        </label>
      </div>

      <div className="grid grid-cols-[minmax(0,1fr)] gap-3 xl:grid-cols-[minmax(0,1fr)_340px]">
        <Panel data-enter className="min-w-0">
          <div ref={list}>
            {failed ? (
              <Empty icon={<Video />} title="Meetings couldn't be loaded" body="Something went wrong on our side. Refresh in a moment." />
            ) : groups.length === 0 ? (
              find.trim() ? (
                <Empty icon={<Search />} title="No matches" body={`Nothing ${view} matches “${find.trim()}”.`} />
              ) : view === "upcoming" && !day ? (
                <Empty
                  icon={<CalendarPlus />}
                  title="Nothing scheduled"
                  body="Put a meeting on the calendar and share the link ahead of time."
                  actions={<Button onClick={openSchedule}>Schedule a meeting</Button>}
                  className="py-16"
                />
              ) : (
                <Empty icon={<Video />} title={day ? "Nothing on this day" : view === "past" ? "No past meetings yet" : "Nothing cancelled"} className="py-16" />
              )
            ) : (
              groups.map((g, gi) => (
                <section key={g.key} className="border-b border-hairline last:border-0">
                  <header className={cn("sticky top-16 z-10 flex items-center gap-2 border-b border-hairline bg-sheet px-5 py-3 lg:top-[68px]", gi === 0 && "rounded-t-panel")}>
                    <h2 className="text-[13px] font-bold text-content">{dayWord(g.day, now)}</h2>
                    {dayWord(g.day, now) !== g.day.toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long" }) && (
                      <span className="text-[12px] text-content-3">{g.day.toLocaleDateString(undefined, { day: "numeric", month: "long" })}</span>
                    )}
                    <Pill tone="muted" className="ml-auto">
                      {g.items.length}
                    </Pill>
                  </header>
                  <ol className="px-2 pb-2">
                    {g.items.map((m) => (
                      <Row key={m.id} m={m} view={day ? "upcoming" : view} now={now} />
                    ))}
                  </ol>
                </section>
              ))
            )}
          </div>
        </Panel>

        <div className="flex flex-col gap-3">
          <MonthCalendar meetings={scoped} now={now} selected={day} onSelect={setDay} />
          <Panel data-enter className="p-5">
            <p className="text-[13.5px] font-bold text-content">Have people join you anytime</p>
            <p className="mt-1 text-[12.5px] leading-relaxed text-content-3">Your room has a permanent link, so you can skip scheduling for quick conversations.</p>
            <Button asChild variant="soft" size="sm" className="mt-4">
              <Link href="/personal-room">
                Open your room <ArrowRight />
              </Link>
            </Button>
          </Panel>
        </div>
      </div>
    </div>
  );
}

function Row({ m, view, now }: { m: MyMeeting; view: View; now: Date }) {
  const { toast } = useToast();
  const s = deriveMeetingStatus(m);
  const at = anchor(m, view);
  const live = s === "live";
  const cancelled = s === "cancelled";
  const ended = s === "ended";
  const soon = s === "scheduled" && at.getTime() - now.getTime() < 15 * 60_000;
  const mins = Math.round((at.getTime() - now.getTime()) / 60_000);

  const copy = async (e: React.MouseEvent) => {
    e.preventDefault();
    await navigator.clipboard.writeText(meetingUrl(m.code ?? m.id));
    toast({ title: "Invite link copied" });
  };

  return (
    <li data-line>
      <Link
        href={live ? `/meeting/${m.code ?? m.id}` : `/meetings/${m.id}`}
        className="group grid grid-cols-[3.25rem_4px_minmax(0,1fr)_auto] items-center gap-x-3.5 rounded-2xl px-3 py-3 transition-colors hover:bg-content/[0.035]"
      >
        <span className="text-right">
          <span className={cn("block font-mono text-[13px] font-medium", cancelled ? "text-content-3 line-through" : "text-content")}>
            {m.scheduledAt || m.startedAt ? clock(at) : "Open"}
          </span>
          {ended && m.startedAt && m.endedAt && <span className="block font-mono text-[10.5px] text-content-3">{span(m.startedAt, m.endedAt)}</span>}
        </span>
        <span className={cn("h-10 rounded-full", live ? "bg-danger" : cancelled || ended ? "bg-content-3/30" : "bg-brand")} />
        <span className="min-w-0">
          <span className={cn("block truncate text-[14px] font-bold", cancelled ? "text-content-3 line-through" : "text-content")}>{m.title}</span>
          <span className="mt-1 flex items-center gap-2 text-[12px] text-content-3">
            <WorkspaceGlyph name={m.workspaceName ?? "Personal"} size={16} />
            <span className="truncate">{m.workspaceName ?? "Personal"}</span>
            {live && <StatusDot tone="live">Live</StatusDot>}
            {!live && s === "scheduled" && mins > 0 && mins < 24 * 60 && <span>· in {mins < 60 ? `${mins} min` : `${Math.round(mins / 60)} h`}</span>}
            {m.participantCount > 0 && (
              <span className="hidden items-center gap-1 sm:flex">
                · <Users className="h-3 w-3" /> {m.participantCount}
              </span>
            )}
          </span>
        </span>
        <span className="flex items-center gap-1.5">
          {ended && (
            <span className="hidden items-center gap-1.5 md:flex">
              {m.decisionCount > 0 && <Pill tone="brand">{m.decisionCount} decided</Pill>}
              {m.openTaskCount > 0 && <Pill tone="warn">{m.openTaskCount} open</Pill>}
              {m.recordingCount > 0 && <Pill>Recording</Pill>}
            </span>
          )}
          {(live || s === "scheduled") && (
            <Hint label="Copy invite link">
              <button onClick={copy} className="hidden h-8 w-8 place-items-center rounded-full text-content-3 ring-1 ring-inset ring-hairline transition-colors hover:text-content group-hover:grid" aria-label="Copy invite link">
                <Copy className="h-3.5 w-3.5" />
              </button>
            </Hint>
          )}
          {live || soon ? (
            <span className={cn("rounded-full px-3.5 py-1.5 text-[12px] font-bold", live ? "bg-danger text-white" : "bg-signal text-signal-on")}>Join</span>
          ) : (
            <ArrowRight className="h-4 w-4 text-content-3 transition-transform duration-200 group-hover:translate-x-0.5 group-hover:text-content" />
          )}
        </span>
      </Link>
    </li>
  );
}

/** Month grid: dots mark days with meetings, today is ringed, the selected day is solid Soft Violet -- a calendar selection is secondary emphasis, not an action, so it stays off Electric Violet. */
function MonthCalendar({ meetings, now, selected, onSelect }: { meetings: MyMeeting[]; now: Date; selected: Date | null; onSelect: (d: Date | null) => void }) {
  const [cursor, setCursor] = useState(() => new Date(now.getFullYear(), now.getMonth(), 1));
  const grid = useRef<HTMLDivElement>(null);

  const days = useMemo(() => {
    const first = new Date(cursor);
    const offset = (first.getDay() + 6) % 7;
    return Array.from({ length: 42 }, (_, i) => new Date(cursor.getFullYear(), cursor.getMonth(), 1 - offset + i));
  }, [cursor]);

  const marks = useMemo(() => {
    const map = new Map<string, { live: boolean; n: number }>();
    for (const m of meetings) {
      if (deriveMeetingStatus(m) === "cancelled") continue;
      const at = m.startedAt ?? m.scheduledAt;
      if (!at) continue;
      const k = startOfDay(at).toDateString();
      const cur = map.get(k) ?? { live: false, n: 0 };
      map.set(k, { live: cur.live || deriveMeetingStatus(m) === "live", n: cur.n + 1 });
    }
    return map;
  }, [meetings]);

  const move = (delta: number) => {
    setCursor((c) => new Date(c.getFullYear(), c.getMonth() + delta, 1));
    if (grid.current && !prefersReducedMotion()) gsap.fromTo(grid.current, { x: 14 * delta, autoAlpha: 0 }, { x: 0, autoAlpha: 1, duration: dur.md, ease: ease.enter });
  };

  return (
    <Panel data-enter>
      <PanelHeader
        title={cursor.toLocaleDateString(undefined, { month: "long", year: "numeric" })}
        subtitle="Pick a day to filter"
        actions={
          <>
            <button onClick={() => move(-1)} className="grid h-8 w-8 place-items-center rounded-full ring-1 ring-inset ring-hairline text-content-2 hover:text-content" aria-label="Previous month">
              <ChevronLeft className="h-4 w-4" />
            </button>
            <button onClick={() => move(1)} className="grid h-8 w-8 place-items-center rounded-full ring-1 ring-inset ring-hairline text-content-2 hover:text-content" aria-label="Next month">
              <ChevronRight className="h-4 w-4" />
            </button>
          </>
        }
      />
      <div className="px-4 pb-4">
        <div className="grid grid-cols-7 pb-1 text-center text-[11px] font-semibold text-content-3">
          {["M", "T", "W", "T", "F", "S", "S"].map((d, i) => (
            <span key={i} className="py-1">
              {d}
            </span>
          ))}
        </div>
        <div ref={grid} className="grid grid-cols-7 gap-0.5">
          {days.map((d) => {
            const inMonth = d.getMonth() === cursor.getMonth();
            const mark = marks.get(d.toDateString());
            const sel = selected && isSameDay(d, selected);
            const today = isSameDay(d, now);
            return (
              <button
                key={d.toISOString()}
                onClick={() => onSelect(sel ? null : d)}
                className={cn(
                  "relative flex aspect-square flex-col items-center justify-center rounded-full text-[12.5px] font-semibold transition-colors",
                  sel ? "bg-brand/[0.18] text-content ring-1 ring-inset ring-brand/40" : today ? "text-content ring-1 ring-inset ring-brand" : inMonth ? "text-content-2 hover:bg-content/[0.06]" : "text-content-3/50 hover:bg-content/[0.04]"
                )}
                aria-label={`${d.toDateString()}${mark ? `, ${mark.n} meetings` : ""}`}
                aria-pressed={!!sel}
              >
                {d.getDate()}
                {mark && <span className={cn("absolute bottom-1.5 h-1 w-1 rounded-full", mark.live ? "bg-danger" : "bg-brand")} />}
              </button>
            );
          })}
        </div>
      </div>
    </Panel>
  );
}
