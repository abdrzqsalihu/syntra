"use client";

import { ArrowRight, CalendarDays, CheckSquare, Gavel, History, NotebookPen, UserPlus, Users, Video } from "lucide-react";
import Link from "next/link";
import { useMemo } from "react";

import type { MyMeeting } from "@/actions/library.actions";
import type { ActivityItem } from "@/actions/workspace.actions";
import PageSkeleton from "@/components/paper/PageSkeleton";
import { useShell } from "@/components/shell/ShellProvider";
import { Avatar, AvatarStack, Empty, Panel, PanelHeader, Pill, StatusDot } from "@/components/ui/bits";
import { Button } from "@/components/ui/button";
import { clock, dayWord, isSameDay, relative, shortDate } from "@/lib/format";
import { deriveMeetingStatus } from "@/lib/meeting-status";
import { useEntrance } from "@/lib/motion";
import { useNow } from "@/lib/useNow";
import { cn } from "@/lib/utils";

const KIND: Record<ActivityItem["kind"], { label: string; icon: typeof Video; tone: string }> = {
  meeting: { label: "Meeting", icon: Video, tone: "bg-tile text-content-2 ring-1 ring-inset ring-hairline" },
  decision: { label: "Decision", icon: Gavel, tone: "bg-gold text-gold-on" },
  note: { label: "Note", icon: NotebookPen, tone: "bg-tile text-content-2" },
  task: { label: "Task", icon: CheckSquare, tone: "bg-warn/15 text-warn" },
  member: { label: "People", icon: UserPlus, tone: "bg-ok/15 text-ok" },
};

/** Workspace overview: the numbers, what happened lately, what's coming, who's here. */
export default function WorkspaceOverview({
  id,
  name,
  activity,
  memberCount,
  members,
  meetings,
}: {
  id: string;
  name: string;
  activity: ActivityItem[];
  memberCount: number;
  members: { name: string; image: string | null }[];
  meetings: MyMeeting[];
}) {
  const { openSchedule } = useShell();
  const now = useNow(60_000);
  const scope = useEntrance<HTMLDivElement>([!!now]);

  const held = meetings.filter((m) => deriveMeetingStatus(m) === "ended").length;
  const decisions = meetings.reduce((s, m) => s + m.decisionCount, 0);
  const open = meetings.reduce((s, m) => s + m.openTaskCount, 0);
  const ahead = useMemo(
    () =>
      meetings
        .filter((m) => ["live", "scheduled"].includes(deriveMeetingStatus(m)))
        .sort((a, b) => +new Date(a.startedAt ?? a.scheduledAt ?? a.createdAt) - +new Date(b.startedAt ?? b.scheduledAt ?? b.createdAt))
        .slice(0, 5),
    [meetings]
  );

  if (!now) return <PageSkeleton rows={5} wide />;

  const figures = [
    { label: "Members", value: memberCount, icon: Users },
    { label: "Meetings held", value: held, icon: Video },
    { label: "Decisions", value: decisions, icon: Gavel },
    { label: "Open tasks", value: open, icon: CheckSquare },
  ];

  return (
    <div ref={scope} className="flex flex-col gap-3">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {figures.map((f) => (
          <Panel key={f.label} data-enter className="flex items-center gap-3 p-4">
            <span className="grid h-11 w-11 shrink-0 place-items-center rounded-full ring-1 ring-inset ring-hairline-strong">
              <f.icon className="h-[18px] w-[18px] text-content-2" strokeWidth={1.8} />
            </span>
            <div>
              <p className="text-[12px] font-semibold text-content-3">{f.label}</p>
              <p className="text-[22px] font-bold leading-tight tracking-head text-content">{f.value}</p>
            </div>
          </Panel>
        ))}
      </div>

      <div className="grid grid-cols-[minmax(0,1fr)] gap-3 xl:grid-cols-[minmax(0,1fr)_368px]">
        <Panel data-enter className="min-w-0">
          <PanelHeader icon={<History />} title="Recent activity" subtitle={`What's happened in ${name}`} />
          {activity.length === 0 ? (
            <Empty icon={<History />} title="Nothing here yet" body="Meetings, decisions, notes and new members show up here as they happen." className="pb-12" />
          ) : (
            <ol className="relative px-5 pb-5">
              <span className="absolute bottom-6 left-[39px] top-2 w-px bg-hairline" aria-hidden />
              {activity.map((item, i) => {
                const k = KIND[item.kind];
                const meetingId = item.kind === "meeting" ? item.id : item.kind === "member" ? null : item.meetingId;
                const newDay = i === 0 || !isSameDay(activity[i - 1].at, item.at);
                const inner = (
                  <div className="relative flex gap-3.5 py-2.5">
                    <span className={cn("relative z-10 grid h-10 w-10 shrink-0 place-items-center rounded-full ring-4 ring-sheet", k.tone)}>
                      <k.icon className="h-4 w-4" strokeWidth={1.9} />
                    </span>
                    <div className="min-w-0 flex-1 pt-0.5">
                      <p className="flex items-center gap-2 text-[12px] text-content-3">
                        <span className="font-semibold text-content-2">{k.label}</span>
                        {"authorName" in item && <span>· {item.authorName}</span>}
                        <span className="ml-auto shrink-0 font-mono text-[11px]">{clock(item.at)}</span>
                      </p>
                      {item.kind === "decision" || item.kind === "note" ? (
                        <p className="mt-1.5 rounded-2xl rounded-tl-md bg-sunken px-3.5 py-2.5 text-[13px] leading-relaxed text-content ring-1 ring-inset ring-hairline">{item.title}</p>
                      ) : (
                        <p className="mt-0.5 truncate text-[13.5px] font-semibold text-content">{item.title}</p>
                      )}
                    </div>
                  </div>
                );
                return (
                  <li key={`${item.kind}-${item.id}`}>
                    {newDay && <p className="relative z-10 ml-[52px] mt-3 text-[11px] font-semibold uppercase tracking-[0.06em] text-content-3 first:mt-0">{dayWord(item.at, now)}</p>}
                    {meetingId ? (
                      <Link href={`/meetings/${meetingId}`} className="block rounded-2xl transition-colors hover:bg-content/[0.025]">
                        {inner}
                      </Link>
                    ) : (
                      inner
                    )}
                  </li>
                );
              })}
            </ol>
          )}
        </Panel>

        <div className="flex flex-col gap-3">
          <Panel data-enter>
            <PanelHeader
              icon={<CalendarDays />}
              title="Coming up"
              subtitle={ahead.length ? `${ahead.length} scheduled` : "Nothing scheduled"}
              actions={
                <Link href={`/meetings?in=${id}`} className="text-[12px] font-semibold text-content-3 hover:text-content">
                  All
                </Link>
              }
            />
            <div className="px-2 pb-3">
              {ahead.map((m) => {
                const s = deriveMeetingStatus(m);
                const at = new Date(m.startedAt ?? m.scheduledAt ?? m.createdAt);
                return (
                  <Link key={m.id} href={s === "live" ? `/meeting/${m.code ?? m.id}` : `/meetings/${m.id}`} className="flex items-center gap-3 rounded-2xl p-2.5 transition-colors hover:bg-content/[0.04]">
                    <span className="grid w-12 shrink-0 place-items-center rounded-xl bg-sunken py-1.5 ring-1 ring-inset ring-hairline">
                      <span className="text-[10px] font-bold uppercase text-content-3">{at.toLocaleDateString(undefined, { month: "short" })}</span>
                      <span className="text-[16px] font-bold leading-none text-content">{at.getDate()}</span>
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[13px] font-bold text-content">{m.title}</span>
                      {s === "live" ? <StatusDot tone="live">Live now</StatusDot> : <span className="text-[12px] text-content-3">{clock(at)} · {relative(at, now)}</span>}
                    </span>
                  </Link>
                );
              })}
              <div className="px-2.5 pt-2">
                <Button variant="soft" size="sm" className="w-full" onClick={openSchedule}>
                  Schedule in {name}
                </Button>
              </div>
            </div>
          </Panel>

          <Panel data-enter className="p-5">
            <div className="flex items-center justify-between">
              <p className="text-[14px] font-bold text-content">People</p>
              <Link href={`/workspaces/${id}/members`} className="flex items-center gap-1 text-[12px] font-semibold text-content-3 hover:text-content">
                Manage <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            </div>
            <div className="mt-4 flex items-center justify-between">
              <AvatarStack people={members} max={6} size={36} />
              <Pill>{memberCount} members</Pill>
            </div>
            {members[0] && (
              <p className="mt-4 flex items-center gap-2 text-[12px] text-content-3">
                <Avatar name={members[0].name} src={members[0].image} size={18} /> {members[0].name} and {Math.max(0, memberCount - 1)} others
              </p>
            )}
          </Panel>

          {ahead.length === 0 && (
            <p className="px-2 text-center text-[11.5px] text-content-3">Last meeting: {meetings[0] ? shortDate(meetings[0].createdAt) : "none yet"}</p>
          )}
        </div>
      </div>
    </div>
  );
}
