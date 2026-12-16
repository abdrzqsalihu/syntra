"use client";

import * as DialogPrimitive from "@radix-ui/react-dialog";
import { Command } from "cmdk";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";

import { listMyMeetings, type MyMeeting } from "@/actions/library.actions";
import { searchWorkspace, type SearchResult } from "@/actions/search.actions";
import { Kbd } from "@/components/ui/bits";
import { deriveMeetingStatus } from "@/lib/meeting-status";
import { shortDate } from "@/lib/format";

import { useShell } from "./ShellProvider";
import { applyTheme } from "./theme";

const KIND_WORD: Record<SearchResult["kind"], string> = {
  meeting: "Meeting",
  decision: "Decision",
  note: "Note",
  task: "Task",
};

function Item({
  onSelect,
  children,
  meta,
  value,
  keywords,
}: {
  onSelect: () => void;
  children: React.ReactNode;
  meta?: React.ReactNode;
  value: string;
  keywords?: string[];
}) {
  return (
    <Command.Item
      value={value}
      keywords={keywords}
      onSelect={onSelect}
      className="group flex h-10 cursor-default items-center gap-3 rounded-xl px-3 text-[13px] font-semibold text-content-2 outline-none data-[selected=true]:bg-content/[0.06] data-[selected=true]:text-content"
    >
      <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-transparent group-data-[selected=true]:bg-signal" aria-hidden />
      <span className="min-w-0 flex-1 truncate">{children}</span>
      {meta && <span className="shrink-0 font-mono text-[10.5px] text-content-3">{meta}</span>}
    </Command.Item>
  );
}

const groupClass =
  "[&_[cmdk-group-heading]]:px-3 [&_[cmdk-group-heading]]:pb-1.5 [&_[cmdk-group-heading]]:pt-3 [&_[cmdk-group-heading]]:text-[11px] [&_[cmdk-group-heading]]:font-semibold [&_[cmdk-group-heading]]:uppercase [&_[cmdk-group-heading]]:tracking-[0.06em] [&_[cmdk-group-heading]]:text-content-3";

/**
 * ⌘K. One field that goes anywhere: pages, actions, every meeting you can
 * open by title, and -- inside a workspace -- the full text of its notes,
 * decisions and tasks (searchWorkspace). Replaces the old inline search box.
 */
export default function CommandPalette({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const router = useRouter();
  const { workspace, workspaces, startNow, openSchedule, openJoin, setWorkspaceId } = useShell();
  const [query, setQuery] = useState("");
  const [meetings, setMeetings] = useState<MyMeeting[] | null>(null);
  const [results, setResults] = useState<SearchResult[]>([]);
  const [searching, setSearching] = useState(false);
  const reqId = useRef(0);

  useEffect(() => {
    if (!open) return;
    setQuery("");
    setResults([]);
    listMyMeetings().then((r) => r.ok && setMeetings(r.data));
  }, [open]);

  useEffect(() => {
    const q = query.trim();
    if (!workspace || q.length < 2) {
      setResults([]);
      setSearching(false);
      return;
    }
    setSearching(true);
    const id = ++reqId.current;
    const t = setTimeout(async () => {
      const res = await searchWorkspace(workspace.id, q);
      if (id !== reqId.current) return;
      setResults(res.ok ? res.data.filter((r) => r.kind !== "meeting") : []);
      setSearching(false);
    }, 250);
    return () => clearTimeout(t);
  }, [query, workspace]);

  const go = (href: string) => {
    onOpenChange(false);
    router.push(href);
  };
  const run = (fn: () => void) => {
    onOpenChange(false);
    fn();
  };

  const wsBase = workspace ? `/workspaces/${workspace.id}` : null;

  return (
    <DialogPrimitive.Root open={open} onOpenChange={onOpenChange}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-[rgb(12_10_16/0.32)] data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0" />
        <DialogPrimitive.Content
          aria-describedby={undefined}
          className="fixed left-1/2 top-[12vh] z-50 w-[calc(100%-1.5rem)] max-w-[620px] -translate-x-1/2 overflow-hidden rounded-panel border border-hairline-strong bg-float text-content data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 data-[state=open]:slide-in-from-top-1"
        >
          <DialogPrimitive.Title className="sr-only">Go to anything</DialogPrimitive.Title>
          <Command loop className="flex max-h-[min(70vh,560px)] flex-col">
            <div className="flex items-center gap-3 border-b border-hairline px-4">
              <Command.Input
                value={query}
                onValueChange={setQuery}
                placeholder={workspace ? `Search ${workspace.name}, or go to…` : "Search meetings, or go to…"}
                className="h-14 min-w-0 flex-1 bg-transparent text-[15px] font-medium text-content outline-none placeholder:text-content-3"
              />
              {searching ? (
                <span className="font-mono text-[10.5px] text-content-3">searching</span>
              ) : (
                <Kbd>esc</Kbd>
              )}
            </div>
            <Command.List className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-1.5">
              <Command.Empty className="px-3 py-10 text-center text-sm text-content-3">
                Nothing by that name{workspace ? ` in ${workspace.name}` : ""}.
              </Command.Empty>

              {results.length > 0 && (
                <Command.Group heading={`In ${workspace?.name}`} className={groupClass}>
                  {results.map((r) => (
                    <Item
                      key={`${r.kind}-${r.id}`}
                      value={`${r.kind}-${r.id}`}
                      keywords={[query, r.title, r.meetingTitle ?? ""]}
                      onSelect={() => r.meetingId && go(`/meetings/${r.meetingId}`)}
                      meta={KIND_WORD[r.kind] + (r.status === "done" ? " · done" : "")}
                    >
                      {r.title}
                      {r.meetingTitle && <span className="text-content-3"> — {r.meetingTitle}</span>}
                    </Item>
                  ))}
                </Command.Group>
              )}

              <Command.Group heading="Do" className={groupClass}>
                <Item value="start meeting now" keywords={["new", "instant"]} onSelect={() => run(() => startNow())} meta={workspace?.name ?? "Personal"}>
                  Start a meeting now
                </Item>
                <Item value="schedule meeting" keywords={["new", "plan", "calendar"]} onSelect={() => run(openSchedule)}>
                  Schedule a meeting
                </Item>
                <Item value="join with link" keywords={["code", "url"]} onSelect={() => run(openJoin)}>
                  Join with a link
                </Item>
              </Command.Group>

              <Command.Group heading="Go to" className={groupClass}>
                <Item value="home" keywords={["dashboard", "today"]} onSelect={() => go("/dashboard")}>
                  Home
                </Item>
                <Item value="meetings" keywords={["upcoming", "past", "previous"]} onSelect={() => go("/meetings")}>
                  Meetings
                </Item>
                <Item value="recordings" keywords={["video"]} onSelect={() => go("/recordings")}>
                  Recordings
                </Item>
                <Item value="your room" keywords={["personal room"]} onSelect={() => go("/personal-room")}>
                  Your room
                </Item>
                {wsBase && (
                  <>
                    <Item value={`${workspace!.name} overview`} onSelect={() => go(wsBase)}>
                      {workspace!.name} · Overview
                    </Item>
                    <Item value={`${workspace!.name} members`} keywords={["invite", "people"]} onSelect={() => go(`${wsBase}/members`)}>
                      {workspace!.name} · Members
                    </Item>
                    <Item value={`${workspace!.name} settings`} keywords={["rename", "audit"]} onSelect={() => go(`${wsBase}/settings`)}>
                      {workspace!.name} · Settings
                    </Item>
                  </>
                )}
                <Item value="settings account" keywords={["profile", "preferences", "email"]} onSelect={() => go("/settings")}>
                  Settings
                </Item>
              </Command.Group>

              {workspaces.length > 0 && (
                <Command.Group heading="Switch to" className={groupClass}>
                  <Item value="switch personal" onSelect={() => run(() => setWorkspaceId(null))} meta={!workspace ? "current" : undefined}>
                    Personal
                  </Item>
                  {workspaces.map((w) => (
                    <Item
                      key={w.id}
                      value={`switch ${w.name}`}
                      onSelect={() => {
                        setWorkspaceId(w.id);
                        go(`/workspaces/${w.id}`);
                      }}
                      meta={workspace?.id === w.id ? "current" : undefined}
                    >
                      {w.name}
                    </Item>
                  ))}
                </Command.Group>
              )}

              {meetings && meetings.length > 0 && (
                <Command.Group heading="Meetings" className={groupClass}>
                  {meetings.slice(0, 200).map((m) => {
                    const s = deriveMeetingStatus(m);
                    const when = m.scheduledAt ?? m.startedAt ?? m.createdAt;
                    return (
                      <Item
                        key={m.id}
                        value={`meeting ${m.id}`}
                        keywords={[m.title, m.workspaceName ?? "personal"]}
                        onSelect={() => go(`/meetings/${m.id}`)}
                        meta={s === "live" ? "live" : shortDate(when)}
                      >
                        {m.title}
                        {m.workspaceName && <span className="text-content-3"> · {m.workspaceName}</span>}
                      </Item>
                    );
                  })}
                </Command.Group>
              )}

              <Command.Group heading="Appearance" className={groupClass}>
                <Item value="theme paper light" onSelect={() => run(() => applyTheme("light"))}>
                  Light theme
                </Item>
                <Item value="theme night dark" onSelect={() => run(() => applyTheme("dark"))}>
                  Dark theme
                </Item>
                <Item value="theme system" onSelect={() => run(() => applyTheme("system"))}>
                  Match system
                </Item>
              </Command.Group>
            </Command.List>
            <div className="flex items-center gap-4 border-t border-hairline px-4 py-2 font-mono text-[10px] text-content-3">
              <span className="flex items-center gap-1.5">
                <Kbd>↑</Kbd>
                <Kbd>↓</Kbd> move
              </span>
              <span className="flex items-center gap-1.5">
                <Kbd>↵</Kbd> open
              </span>
              <span className="ml-auto">{workspace ? `Searching ${workspace.name}` : "Personal"}</span>
            </div>
          </Command>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
