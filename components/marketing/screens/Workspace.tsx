"use client";

import { ArrowRight, CalendarDays, CheckSquare, ChevronDown, Gavel, History, LayoutGrid, Mail, NotebookPen, Settings, UserPlus, Users, Video } from "lucide-react";
import { useState } from "react";

import { Avatar, AvatarStack, Panel, PanelHeader, Pill, WorkspaceGlyph } from "@/components/ui/bits";
import { cn } from "@/lib/utils";

import { WORKSPACES, type WorkspaceName } from "./demo";

/**
 * A workspace as the app draws it: the masthead (components/workspace/
 * WorkspaceMasthead.tsx) with Overview / Members / Settings, then either the
 * overview (WorkspaceOverview.tsx: figures, recent activity, coming up,
 * people) or the members page (WorkspaceMembers.tsx: invite form, the
 * members table, pending invitations). The tabs switch and the invite form
 * works, locally.
 */

export type WorkspaceView = "overview" | "members";

const KIND = {
  meeting: { label: "Meeting", icon: Video, tone: "bg-tile text-content-2 ring-1 ring-inset ring-hairline" },
  decision: { label: "Decision", icon: Gavel, tone: "bg-gold text-gold-on" },
  note: { label: "Note", icon: NotebookPen, tone: "bg-tile text-content-2" },
  task: { label: "Task", icon: CheckSquare, tone: "bg-warn/15 text-warn" },
  member: { label: "People", icon: UserPlus, tone: "bg-ok/15 text-ok" },
};

export default function WorkspaceScreen({
  workspace,
  view,
  onView,
  compact = false,
}: {
  workspace: WorkspaceName;
  view: WorkspaceView;
  onView: (v: WorkspaceView) => void;
  compact?: boolean;
}) {
  const ws = WORKSPACES[workspace];
  const [email, setEmail] = useState("");
  const [invites, setInvites] = useState<string[]>([]);
  const canManage = ws.role === "owner";

  const invite = (e: React.FormEvent) => {
    e.preventDefault();
    const v = email.trim();
    if (!v) return;
    setInvites((l) => [v, ...l.filter((x) => x !== v)].slice(0, 3));
    setEmail("");
  };

  return (
    <div className="flex flex-col gap-3 bg-canvas p-5 text-content sm:p-6">
      {/* masthead */}
      <Panel className="overflow-hidden p-5 sm:p-6">
        <div className="flex flex-wrap items-center gap-4">
          <WorkspaceGlyph name={workspace} size={compact ? 44 : 56} />
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2">
              <p className="truncate text-[24px] font-bold leading-tight tracking-head sm:text-[26px]">{workspace}</p>
              <Pill tone="signal" className="capitalize">
                {ws.role}
              </Pill>
            </div>
            {!compact && <p className="mt-0.5 text-[13px] text-content-2">Shared meetings, decisions and recordings for everyone in {workspace}.</p>}
          </div>
          {!compact && <span className="inline-flex h-10 items-center rounded-full bg-signal px-4 text-[13.5px] font-semibold text-signal-on">Meet now</span>}
        </div>
        <div className="relative mt-5 inline-flex rounded-full bg-sunken/80 p-1 ring-1 ring-inset ring-hairline" role="tablist" aria-label="Workspace (demo)">
          {(
            [
              ["overview", "Overview", LayoutGrid],
              ["members", "Members", Users],
              ["settings", "Settings", Settings],
            ] as const
          ).map(([id, label, Icon]) => {
            const on = view === id;
            return (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={on}
                disabled={id === "settings"}
                onClick={() => id !== "settings" && onView(id)}
                className={cn(
                  "relative flex h-9 items-center gap-2 rounded-full px-4 text-[13px] font-bold transition-colors duration-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/60 disabled:cursor-default",
                  on ? "bg-content text-canvas" : "text-content-2 enabled:hover:text-content"
                )}
              >
                <Icon className="h-4 w-4" />
                <span className={cn(compact && id !== "overview" && id !== "members" && "hidden")}>{label}</span>
              </button>
            );
          })}
        </div>
      </Panel>

      <div key={`${workspace}-${view}`} className="mk-arrive flex flex-col gap-3">
        {view === "overview" ? (
          <>
            <div className={cn("grid gap-3", compact ? "grid-cols-2" : "grid-cols-4")}>
              {[
                { label: "Members", value: ws.figures.members, icon: Users },
                { label: "Meetings held", value: ws.figures.held, icon: Video },
                { label: "Decisions", value: ws.figures.decisions, icon: Gavel },
                { label: "Open tasks", value: ws.figures.open, icon: CheckSquare },
              ].map((f) => (
                <Panel key={f.label} className="flex items-center gap-3 p-4">
                  <span className="grid h-11 w-11 shrink-0 place-items-center rounded-full ring-1 ring-inset ring-hairline-strong">
                    <f.icon className="h-[18px] w-[18px] text-content-2" />
                  </span>
                  <div>
                    <p className="text-[12px] font-semibold text-content-3">{f.label}</p>
                    <p className="text-[22px] font-bold leading-tight tracking-head">{f.value}</p>
                  </div>
                </Panel>
              ))}
            </div>
            <div className={cn("grid gap-3", !compact && "grid-cols-[minmax(0,1fr)_340px]")}>
              <Panel className="min-w-0">
                <PanelHeader icon={<History />} title="Recent activity" subtitle={`What's happened in ${workspace}`} />
                <ol className="relative px-5 pb-5">
                  <span className="absolute bottom-6 left-[39px] top-2 w-px bg-hairline" aria-hidden />
                  {ws.activity.map((item, i) => {
                    const k = KIND[item.kind];
                    return (
                      <li key={i} className="relative flex gap-3.5 py-2.5">
                        <span className={cn("relative z-10 grid h-10 w-10 shrink-0 place-items-center rounded-full ring-4 ring-sheet", k.tone)}>
                          <k.icon className="h-4 w-4" />
                        </span>
                        <div className="min-w-0 flex-1 pt-0.5">
                          <p className="flex items-center gap-2 text-[12px] text-content-3">
                            <span className="font-semibold text-content-2">{k.label}</span>
                            {"who" in item && <span>· {item.who}</span>}
                            <span className="ml-auto font-mono text-[11px]">{item.at}</span>
                          </p>
                          {item.kind === "decision" || item.kind === "note" ? (
                            <p className="mt-1.5 rounded-2xl rounded-tl-md bg-sunken px-3.5 py-2.5 text-[13px] leading-relaxed ring-1 ring-inset ring-hairline">{item.title}</p>
                          ) : (
                            <p className="mt-0.5 truncate text-[13.5px] font-semibold">{item.title}</p>
                          )}
                        </div>
                      </li>
                    );
                  })}
                </ol>
              </Panel>
              {!compact && (
                <div className="flex flex-col gap-3">
                  <Panel>
                    <PanelHeader icon={<CalendarDays />} title="Coming up" subtitle={`${ws.ahead.length} scheduled`} actions={<span className="text-[12px] font-semibold text-content-3">All</span>} />
                    <div className="px-2 pb-3">
                      {ws.ahead.map((m) => (
                        <span key={m.title} className="flex items-center gap-3 rounded-2xl p-2.5">
                          <span className="grid w-12 shrink-0 place-items-center rounded-xl bg-sunken py-1.5 ring-1 ring-inset ring-hairline">
                            <span className="text-[10px] font-bold uppercase text-content-3">{m.month}</span>
                            <span className="text-[16px] font-bold leading-none">{m.day}</span>
                          </span>
                          <span className="min-w-0">
                            <span className="block truncate text-[13px] font-bold">{m.title}</span>
                            <span className="text-[12px] text-content-3">{m.when}</span>
                          </span>
                        </span>
                      ))}
                    </div>
                  </Panel>
                  <Panel className="p-5">
                    <div className="flex items-center justify-between">
                      <p className="text-[14px] font-bold">People</p>
                      <span className="flex items-center gap-1 text-[12px] font-semibold text-content-3">
                        Manage <ArrowRight className="h-3.5 w-3.5" />
                      </span>
                    </div>
                    <div className="mt-4 flex items-center justify-between">
                      <AvatarStack people={ws.members.map((m) => ({ name: m.name }))} max={6} size={36} />
                      <Pill>{ws.figures.members} members</Pill>
                    </div>
                  </Panel>
                </div>
              )}
            </div>
          </>
        ) : (
          <>
            {canManage && (
              <Panel className="p-5">
                <div className="flex items-center gap-3">
                  <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-content text-canvas">
                    <UserPlus className="h-[18px] w-[18px]" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="text-[15px] font-bold">Invite people</p>
                    <p className="text-[12px] text-content-3">Can meet and keep records. Invitations last 30 days.</p>
                  </div>
                </div>
                <form onSubmit={invite} className="mt-4 flex flex-wrap items-center gap-2 rounded-[22px] bg-sunken p-1.5 ring-1 ring-inset ring-hairline focus-within:ring-signal/60">
                  <Mail className="ml-3 h-4 w-4 text-content-3" />
                  <input
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="name@company.com"
                    aria-label="Email address (demo)"
                    className="h-9 min-w-[10rem] flex-1 bg-transparent text-[13.5px] outline-none placeholder:text-content-3"
                  />
                  {!compact && (
                    <span className="inline-flex h-9 items-center gap-1.5 rounded-full bg-tile px-3.5 text-[13px] font-medium ring-1 ring-inset ring-hairline">
                      Member <ChevronDown className="h-3.5 w-3.5 text-content-3" />
                    </span>
                  )}
                  <button
                    type="submit"
                    disabled={!email.trim()}
                    className="inline-flex h-9 items-center rounded-full bg-signal px-4 text-[13.5px] font-semibold text-signal-on transition-[filter,opacity,transform] enabled:hover:brightness-110 enabled:active:scale-[0.97] disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-signal/60"
                  >
                    Send invite
                  </button>
                </form>
              </Panel>
            )}
            <Panel>
              <PanelHeader
                icon={<Users />}
                title={
                  <span className="flex items-center gap-2">
                    Members <Pill>{ws.members.length}</Pill>
                  </span>
                }
                subtitle="Everyone who can open this workspace's meetings"
              />
              {!compact && (
                <div className="grid grid-cols-[minmax(0,1fr)_9rem_8rem] gap-4 border-y border-hairline bg-sunken/60 px-5 py-2.5 text-[11px] font-semibold uppercase tracking-[0.06em] text-content-3">
                  <span>Person</span>
                  <span>Role</span>
                  <span>Joined</span>
                </div>
              )}
              <ul className="px-2 py-2">
                {ws.members.map((m) => (
                  <li key={m.email} className={cn("grid items-center gap-4 rounded-2xl px-3 py-2.5", compact ? "grid-cols-[minmax(0,1fr)_auto]" : "grid-cols-[minmax(0,1fr)_9rem_8rem]")}>
                    <div className="flex min-w-0 items-center gap-3">
                      <Avatar name={m.name} size={38} />
                      <div className="min-w-0">
                        <p className="truncate text-[13.5px] font-bold">
                          {m.name}
                          {m.name === "Maya Chen" && <span className="ml-1.5 text-[11.5px] font-semibold text-content-3">You</span>}
                        </p>
                        <p className="truncate text-[12px] text-content-3">{m.email}</p>
                      </div>
                    </div>
                    <div>
                      <Pill tone={m.role === "owner" ? "signal" : "neutral"} className="capitalize">
                        {m.role}
                      </Pill>
                    </div>
                    {!compact && <span className="text-[12.5px] text-content-2">{m.joined}</span>}
                  </li>
                ))}
              </ul>
            </Panel>
            {invites.length > 0 && (
              <Panel className="mk-arrive">
                <PanelHeader icon={<Mail />} title="Pending invitations" subtitle={`${invites.length} waiting for a reply`} />
                <ul className="px-2 pb-2">
                  {invites.map((v) => (
                    <li key={v} className="mk-arrive flex items-center gap-3 rounded-2xl px-3 py-2.5">
                      <span className="grid h-[38px] w-[38px] shrink-0 place-items-center rounded-full bg-tile ring-1 ring-inset ring-hairline">
                        <Mail className="h-4 w-4 text-content-3" />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-[13.5px] font-bold">{v}</span>
                        <span className="block text-[12px] text-content-3">Member · expires in 30 days</span>
                      </span>
                    </li>
                  ))}
                </ul>
              </Panel>
            )}
          </>
        )}
      </div>
    </div>
  );
}
