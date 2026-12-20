"use client";

import {
  ArrowRight,
  Bell,
  CalendarClock,
  CalendarDays,
  CalendarPlus,
  ChevronsUpDown,
  Clapperboard,
  Clock3,
  Copy,
  DoorOpen,
  Gavel,
  LayoutGrid,
  Link2,
  ListTodo,
  PanelLeftClose,
  Play,
  Plus,
  Search,
  Sun,
  Video,
  Zap,
} from "lucide-react";
import type { ReactNode } from "react";

import { BrandTile } from "@/components/brand/DotMark";
import { Avatar, Kbd, Panel, PanelHeader, Pill, WorkspaceGlyph } from "@/components/ui/bits";
import { cn } from "@/lib/utils";

import { DECISIONS, MEETING, TASKS } from "./demo";

/**
 * The dashboard as the app draws it (components/shell/AppShell.tsx and
 * components/home/HomeView.tsx), the afternoon after the design review:
 * the always-dark sidebar, the top bar, the greeting, Next up and Quick
 * actions, the week in numbers, meeting activity, your open tasks, and the
 * right rail -- Today, Recent recordings, Latest decisions. `spot` lights
 * one panel and quiets the rest, so the page can point at where each thing
 * a meeting leaves behind ends up.
 */

export type DashSpot = "next" | "tasks" | "recordings" | "decisions" | null;

function Spot({ id, spot, className, children }: { id: Exclude<DashSpot, null>; spot: DashSpot; className?: string; children: ReactNode }) {
  const dim = spot !== null && spot !== id;
  const lit = spot === id;
  return (
    <div
      className={cn(
        "rounded-panel outline outline-2 outline-offset-[3px] transition-[opacity,filter,outline-color] duration-500",
        lit ? "outline-brand" : "outline-transparent",
        dim && "opacity-45",
        className
      )}
    >
      {children}
    </div>
  );
}

const BARS = [22, 0, 34, 18, 46, 0, 0, 38, 26, 52, 30, 0, 0, 42];

export default function DashboardScreen({ compact = false, spot = null }: { compact?: boolean; spot?: DashSpot }) {
  return (
    <div className="flex gap-3 bg-canvas p-3 text-content" aria-hidden>
      {!compact && <Sidebar dim={false} />}

      <div className="min-w-0 flex-1">
        {/* top bar */}
        <div className="flex h-[60px] items-center gap-3 px-2">
          {compact ? (
            <BrandTile size={32} />
          ) : (
            <span className="flex h-11 w-full max-w-[420px] items-center gap-2.5 rounded-full bg-sheet px-4 text-[13px] text-content-3 ring-1 ring-inset ring-hairline">
              <Search className="h-4 w-4" /> Search meetings, decisions, people…
              <Kbd className="ml-auto">⌘K</Kbd>
            </span>
          )}
          <span className="ml-auto grid h-10 w-10 place-items-center rounded-full bg-sheet text-content-2 ring-1 ring-inset ring-hairline">
            <Sun className="h-[18px] w-[18px]" />
          </span>
        </div>

        <div className="flex flex-col gap-5 px-2 pb-2 pt-2">
          {/* page header */}
          <div className={cn("flex flex-wrap items-end justify-between gap-4 transition-opacity duration-500", spot && "opacity-45")}>
            <div className="min-w-0">
              <p className="mb-1.5 flex items-center gap-1.5 font-mono text-[11.5px] font-medium text-content-2">
                <span className="h-1.5 w-1.5 rounded-full bg-brand" /> 1 on today&apos;s schedule
              </p>
              <p className="text-[28px] font-bold leading-tight tracking-head">Good afternoon, Maya</p>
              <p className="mt-1 text-[13.5px] text-content-2">Here&apos;s what&apos;s happening across your meetings and workspaces.</p>
            </div>
            {!compact && (
              <div className="flex items-center gap-2">
                <span className="inline-flex h-10 items-center gap-2 rounded-full bg-sheet px-4 text-[13px] font-semibold text-content-2 ring-1 ring-inset ring-hairline">
                  <CalendarDays className="h-4 w-4 text-content-3" /> Thu, 17 Dec 2026
                </span>
                <span className="inline-flex h-10 items-center gap-2 rounded-full bg-tile px-4 text-[13.5px] font-semibold ring-1 ring-inset ring-hairline">
                  <CalendarPlus className="h-4 w-4" /> Schedule
                </span>
                <span className="inline-flex h-10 items-center gap-2 rounded-full bg-signal px-4 text-[13.5px] font-semibold text-signal-on">
                  <Video className="h-4 w-4" /> Start meeting
                </span>
              </div>
            )}
          </div>

          <div className={cn("grid gap-3", compact ? "grid-cols-1" : "grid-cols-[minmax(0,1fr)_368px]")}>
            <div className="flex min-w-0 flex-col gap-3">
              <div className={cn("grid gap-3", compact ? "grid-cols-1" : "grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]")}>
                <Spot id="next" spot={spot}>
                  <Panel className="tone-signal flex h-full flex-col overflow-hidden p-6">
                    <div className="flex items-center justify-between gap-3">
                      <Pill tone="brand">Next up</Pill>
                      <span className="text-[12px] font-semibold text-content-3">{MEETING.workspace}</span>
                    </div>
                    <div className="mt-5 flex flex-wrap items-end justify-between gap-4">
                      <div className="min-w-0">
                        <p className="truncate text-[22px] font-bold leading-tight tracking-head">Weekly planning</p>
                        <p className="mt-1 text-[13px] text-content-2">Mon 21 Dec at 09:00</p>
                      </div>
                      <div className="text-right">
                        <p className="tnum text-[30px] font-semibold leading-none tracking-[-0.04em]">3d 18h 59m</p>
                        <p className="mt-1 text-[11px] font-semibold text-content-3">until start</p>
                      </div>
                    </div>
                    <div className="mt-5 flex items-center gap-2 rounded-full bg-sunken/80 py-1.5 pl-4 pr-1.5 ring-1 ring-inset ring-hairline">
                      <span className="min-w-0 flex-1 truncate font-mono text-[12px] text-content-2">syntra.app/meeting/tqe-vrnb-axo</span>
                      <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-tile ring-1 ring-inset ring-hairline">
                        <Copy className="h-3.5 w-3.5" />
                      </span>
                    </div>
                    <div className="mt-4 flex gap-2">
                      <span className="inline-flex h-10 items-center gap-2 rounded-full bg-content px-4 text-[13.5px] font-semibold text-canvas">
                        Open lobby <ArrowRight className="h-4 w-4" />
                      </span>
                      <span className="inline-flex h-10 items-center rounded-full bg-tile px-4 text-[13.5px] font-semibold ring-1 ring-inset ring-hairline">Details</span>
                    </div>
                  </Panel>
                </Spot>

                {!compact && (
                  <Panel className={cn("flex flex-col p-2.5 transition-opacity duration-500", spot && "opacity-45")}>
                    {[
                      { icon: <Video />, t: "Start instant meeting", s: "Personal · straight to the room", hot: true },
                      { icon: <CalendarPlus />, t: "Schedule a meeting", s: "Pick a time and share the link" },
                      { icon: <DoorOpen />, t: "Your room", s: "Your permanent link" },
                    ].map((r) => (
                      <span key={r.t} className="flex items-center gap-3 rounded-2xl p-2.5">
                        <span className={cn("grid h-11 w-11 shrink-0 place-items-center rounded-2xl [&_svg]:h-5 [&_svg]:w-5", r.hot ? "bg-brand/15 text-brand ring-1 ring-inset ring-brand/30" : "bg-tile ring-1 ring-inset ring-hairline")}>{r.icon}</span>
                        <span className="min-w-0">
                          <span className="block text-[13.5px] font-bold">{r.t}</span>
                          <span className="block truncate text-[12px] text-content-3">{r.s}</span>
                        </span>
                      </span>
                    ))}
                    <span className="mt-auto flex items-center gap-2 rounded-full bg-sunken py-1.5 pl-4 pr-1.5 ring-1 ring-inset ring-hairline">
                      <Link2 className="h-4 w-4 text-content-3" />
                      <span className="flex-1 text-[13px] text-content-3">Paste a meeting link to join</span>
                      <span className="h-8 rounded-full bg-content px-3.5 text-[12px] font-bold leading-8 text-canvas opacity-30">Join</span>
                    </span>
                  </Panel>
                )}
              </div>

              <div className={cn("grid gap-3 transition-opacity duration-500", compact ? "grid-cols-2" : "grid-cols-4", spot && "opacity-45")}>
                {[
                  { l: "Meetings this week", v: "8", d: "Up 33%", icon: Video },
                  { l: "Time in meetings", v: "5h 40m", d: "Up 12%", icon: Clock3 },
                  { l: "Decisions made", v: "11", d: "Up 57%", icon: Gavel },
                  { l: "Open tasks", v: "3", d: null, icon: ListTodo },
                ].map((k) => (
                  <Panel key={k.l} className="bg-raised p-4">
                    <div className="flex items-center justify-between gap-2">
                      <p className="truncate text-[12.5px] font-semibold text-content-2">{k.l}</p>
                      <k.icon className="h-4 w-4 shrink-0 text-content-3" />
                    </div>
                    <p className="tnum mt-2.5 text-[28px] font-bold leading-none tracking-head">{k.v}</p>
                    <p className="mt-3 border-t border-hairline pt-2.5 text-[11.5px] font-medium text-content-3">
                      {k.d ? (
                        <>
                          <span className="font-semibold text-ok">{k.d}</span> on last week
                        </>
                      ) : (
                        "0 overdue"
                      )}
                    </p>
                  </Panel>
                ))}
              </div>

              {!compact && (
                <Panel className={cn("transition-opacity duration-500", spot && "opacity-45")}>
                  <PanelHeader title="Meeting activity" subtitle="Time spent in meetings, by day" />
                  <div className="flex items-end justify-between gap-3 px-5">
                    <div>
                      <p className="text-[26px] font-bold leading-none tracking-head">5h 40m</p>
                      <p className="mt-1.5 text-[12px] text-content-3">in 8 meetings over the last 14 days</p>
                    </div>
                    <span className="flex items-center gap-1 rounded-full bg-sunken p-1 ring-1 ring-inset ring-hairline">
                      {["7D", "14D", "30D"].map((r) => (
                        <span key={r} className={cn("h-7 rounded-full px-3 text-[12px] font-semibold leading-7", r === "14D" ? "bg-content text-canvas" : "text-content-3")}>
                          {r}
                        </span>
                      ))}
                    </span>
                  </div>
                  <div className="flex h-[150px] items-end gap-2 px-5 pb-5 pt-5">
                    {BARS.map((h, i) => (
                      <span key={i} className={cn("flex-1 rounded-[6px]", i === BARS.length - 1 ? "bg-brand" : h ? "bg-brand/30" : "bg-content/[0.07]")} style={{ height: h ? `${(h / 52) * 100}%` : 3 }} />
                    ))}
                  </div>
                </Panel>
              )}

              <Spot id="tasks" spot={spot}>
                <Panel>
                  <PanelHeader
                    title={
                      <span className="flex items-center gap-2">
                        Your open tasks <Pill>{TASKS.length}</Pill>
                      </span>
                    }
                    subtitle="Assigned to you in workspace meetings"
                  />
                  <ul className="px-2 pb-2">
                    {TASKS.map((x) => (
                      <li key={x.title} className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3 rounded-2xl px-3 py-3">
                        <span className="h-5 w-5 rounded-full border-[1.5px] border-content-3" />
                        <span className="min-w-0">
                          <span className="block truncate text-[13.5px] font-semibold">{x.title}</span>
                          <span className="block truncate text-[12px] text-content-3">{MEETING.title}</span>
                        </span>
                        <Pill>
                          <CalendarClock className="h-3.5 w-3.5" />
                          {x.due}
                        </Pill>
                      </li>
                    ))}
                  </ul>
                </Panel>
              </Spot>
            </div>

            {/* right rail (stacked below on small screens) */}
            {(
              <div className="flex min-w-0 flex-col gap-3">
                <Panel className={cn("transition-opacity duration-500", spot && "opacity-45", compact && "hidden")}>
                  <PanelHeader icon={<CalendarDays />} title="Today" subtitle="17 December" actions={<span className="text-[12px] font-semibold text-content-3">Calendar</span>} />
                  <div className="grid grid-cols-7 gap-1 px-4">
                    {["M", "T", "W", "T", "F", "S", "S"].map((d, i) => {
                      const n = 14 + i;
                      const sel = n === 17;
                      return (
                        <span key={i} className={cn("flex flex-col items-center gap-1 rounded-2xl py-2", sel ? "bg-brand/[0.18] text-content ring-1 ring-inset ring-brand/40" : "text-content-2")}>
                          <span className={cn("text-[10.5px] font-semibold", sel ? "text-content-2" : "text-content-3")}>{d}</span>
                          <span className="text-[14px] font-bold">{n}</span>
                          <span className={cn("h-1 w-1 rounded-full", sel ? "bg-brand" : n === 15 ? "bg-brand" : "bg-transparent")} />
                        </span>
                      );
                    })}
                  </div>
                  <ol className="flex flex-col gap-1.5 p-3">
                    <li className="flex items-stretch gap-3 rounded-2xl p-2.5 opacity-60">
                      <span className="w-1 shrink-0 rounded-full bg-content-3/40" />
                      <span className="w-11 shrink-0 pt-0.5 font-mono text-[12px] text-content-2">{MEETING.start}</span>
                      <span className="min-w-0">
                        <span className="block truncate text-[13px] font-bold">{MEETING.title}</span>
                        <span className="text-[11.5px] text-content-3">{MEETING.workspace} · 4 joined</span>
                      </span>
                    </li>
                  </ol>
                </Panel>

                <Spot id="recordings" spot={spot}>
                  <Panel>
                    <PanelHeader icon={<Clapperboard />} title="Recent recordings" subtitle="2 latest takes" actions={<span className="text-[12px] font-semibold text-content-3">View all</span>} />
                    <ul className="px-2 pb-2">
                      {[
                        { t: MEETING.title, d: "42:16", m: `${MEETING.workspace} · 17 Dec` },
                        { t: "Hiring sync", d: "18:40", m: "Personal · 15 Dec" },
                      ].map((r) => (
                        <li key={r.t} className="flex items-center gap-3 rounded-2xl p-2.5">
                          <span
                            className="surface-studio relative grid aspect-video w-[92px] shrink-0 place-items-center overflow-hidden rounded-xl ring-1 ring-inset ring-hairline"
                            style={{ background: "radial-gradient(120% 90% at 50% 40%, rgb(var(--sy-float)) 0%, rgb(var(--sy-tile)) 60%, rgb(var(--sy-sheet)) 100%)" }}
                          >
                            <Play className="h-3.5 w-3.5 text-content/70" fill="currentColor" strokeWidth={0} />
                            <span className="absolute bottom-1 right-1 rounded-md bg-black/70 px-1 font-mono text-[9.5px] text-white">{r.d}</span>
                          </span>
                          <span className="min-w-0">
                            <span className="block truncate text-[13px] font-semibold">{r.t}</span>
                            <span className="block truncate text-[11.5px] text-content-3">{r.m}</span>
                          </span>
                        </li>
                      ))}
                    </ul>
                  </Panel>
                </Spot>

                <Spot id="decisions" spot={spot}>
                  <Panel>
                    <PanelHeader icon={<Gavel />} title="Latest decisions" subtitle="What your meetings settled" />
                    <ul className="flex flex-col gap-4 px-5 pb-5">
                      {DECISIONS.map((d) => (
                        <li key={d.at}>
                          <div className="flex items-center justify-between gap-2">
                            <span className="truncate text-[12.5px] font-bold">{MEETING.title}</span>
                            <span className="shrink-0 text-[11px] text-content-3">17 Dec</span>
                          </div>
                          <p className="mt-2 rounded-2xl rounded-tl-md bg-sunken px-3.5 py-2.5 text-[13px] leading-relaxed ring-1 ring-inset ring-hairline">{d.body}</p>
                        </li>
                      ))}
                    </ul>
                  </Panel>
                </Spot>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

function Sidebar({ dim }: { dim: boolean }) {
  return (
    <aside className={cn("surface-dark flex w-[272px] shrink-0 flex-col rounded-panel border border-hairline bg-sheet text-content transition-opacity duration-500", dim && "opacity-50")}>
      <div className="flex h-[68px] items-center justify-between px-4">
        <span className="flex items-center gap-2.5">
          <BrandTile size={34} />
          <span className="text-[18px] font-bold tracking-head">Syntra</span>
        </span>
        <PanelLeftClose className="h-[17px] w-[17px] text-content-3" />
      </div>
      <div className="flex flex-1 flex-col px-3 pb-3">
        <span className="flex items-center gap-3 rounded-2xl bg-tile p-2.5 ring-1 ring-inset ring-hairline">
          <WorkspaceGlyph name="Maya Chen" size={34} />
          <span className="min-w-0 flex-1">
            <span className="block truncate text-[13.5px] font-bold">Personal</span>
            <span className="block truncate text-[11.5px] text-content-3">Your own meetings</span>
          </span>
          <ChevronsUpDown className="h-4 w-4 text-content-3" />
        </span>
        <span className="mt-3 flex gap-2">
          <span className="flex h-10 flex-1 items-center gap-2 rounded-xl bg-sunken px-3 text-[12.5px] font-semibold text-content-2 ring-1 ring-inset ring-hairline">
            <Zap className="h-4 w-4" /> Quick actions <Kbd className="ml-auto">⌘K</Kbd>
          </span>
          <span className="grid h-10 w-10 place-items-center rounded-xl bg-sunken text-content-3 ring-1 ring-inset ring-hairline">
            <Search className="h-4 w-4" />
          </span>
        </span>
        <span className="mt-2 flex h-11 items-center justify-center gap-2 rounded-xl bg-signal text-[13.5px] font-bold text-signal-on">
          <Plus className="h-[18px] w-[18px]" /> New meeting
        </span>
        <p className="mb-1 mt-5 px-3 text-[11px] font-semibold uppercase tracking-[0.06em] text-content-3">Overview</p>
        {[
          { l: "Dashboard", icon: LayoutGrid, on: true },
          { l: "Meetings", icon: CalendarDays, n: 1 },
          { l: "Recordings", icon: Clapperboard },
          { l: "Your room", icon: DoorOpen },
        ].map((x) => (
          <span key={x.l} className={cn("flex h-10 items-center gap-3 rounded-xl px-3 text-[13.5px] font-semibold", x.on ? "bg-brand/[0.14] text-content ring-1 ring-inset ring-brand/25" : "text-content-2")}>
            <x.icon className={cn("h-[18px] w-[18px]", x.on ? "text-brand" : "")} />
            <span className="flex-1">{x.l}</span>
            {x.n && <span className="grid h-5 min-w-5 place-items-center rounded-full px-1.5 text-[10.5px] font-bold bg-brand/20 text-content ring-1 ring-inset ring-brand/30">{x.n}</span>}
          </span>
        ))}
        <div className="mt-5 rounded-2xl ring-1 ring-inset ring-hairline">
          <div className="flex items-center justify-between px-3 pb-1 pt-3">
            <span className="text-[11px] font-semibold uppercase tracking-[0.06em] text-content-3">Workspaces</span>
            <span className="text-[11.5px] font-semibold text-content-3">All</span>
          </div>
          <div className="px-1.5 pb-1.5">
            {["Acme Product", "Design Team"].map((w, i) => (
              <span key={w} className="flex h-9 items-center gap-2.5 rounded-xl px-1.5 text-[13px] font-semibold text-content-2">
                <WorkspaceGlyph name={w} size={22} />
                <span className="flex-1">{w}</span>
                <Kbd>⌘{i + 1}</Kbd>
              </span>
            ))}
          </div>
        </div>
        <div className="mt-auto pt-6">
          <span className="flex h-10 items-center gap-3 rounded-xl px-3 text-[13.5px] font-semibold text-content-2">
            <Bell className="h-[18px] w-[18px] text-content-3" />
            <span className="flex-1">Notifications</span>
            <span className="grid h-5 min-w-5 place-items-center rounded-full px-1.5 text-[10.5px] font-bold bg-brand/20 text-content ring-1 ring-inset ring-brand/30">2</span>
          </span>
          <span className="mt-1 flex items-center gap-3 rounded-2xl p-2">
            <Avatar name="Maya Chen" size={34} presence="online" />
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[13px] font-bold">Maya Chen</span>
              <span className="block truncate text-[11.5px] text-content-3">maya@acme.example</span>
            </span>
            <ChevronsUpDown className="h-4 w-4 text-content-3" />
          </span>
        </div>
      </div>
    </aside>
  );
}
