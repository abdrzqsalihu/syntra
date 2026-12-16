"use client";

import { useRouter } from "next/navigation";
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";

import { createMeeting } from "@/actions/meeting.actions";
import { listMyWorkspaces } from "@/actions/workspace.actions";
import { useToast } from "@/hooks/use-toast";
import type { WorkspaceRole } from "@/lib/workspace-access";

import CommandPalette from "./CommandPalette";
import JoinDialog from "./JoinDialog";
import ScheduleSheet from "./ScheduleSheet";

export type ShellWorkspace = { id: string; name: string; role: WorkspaceRole };
export type ShellStats = { upcoming: number; live: number; recordings: number };

type Shell = {
  workspaces: ShellWorkspace[];
  stats: ShellStats;
  /** The workspace the user is "in". null = personal. Defaults new meetings and scopes search. */
  workspaceId: string | null;
  workspace: ShellWorkspace | null;
  setWorkspaceId: (id: string | null) => void;
  refreshWorkspaces: () => Promise<void>;
  startNow: (workspaceId?: string | null) => Promise<void>;
  starting: boolean;
  openSchedule: () => void;
  openJoin: () => void;
  openPalette: () => void;
};

const ShellContext = createContext<Shell | null>(null);

export function useShell() {
  const ctx = useContext(ShellContext);
  if (!ctx) throw new Error("useShell must be used inside <ShellProvider>");
  return ctx;
}

const CONTEXT_KEY = "syntra-context";

export default function ShellProvider({
  initialWorkspaces,
  stats,
  children,
}: {
  initialWorkspaces: ShellWorkspace[];
  stats: ShellStats;
  children: ReactNode;
}) {
  const router = useRouter();
  const { toast } = useToast();
  const [workspaces, setWorkspaces] = useState(initialWorkspaces);
  const [workspaceId, setWorkspaceIdState] = useState<string | null>(null);
  const [starting, setStarting] = useState(false);
  const [scheduleOpen, setScheduleOpen] = useState(false);
  const [joinOpen, setJoinOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);

  useEffect(() => {
    try {
      const saved = localStorage.getItem(CONTEXT_KEY);
      if (saved && initialWorkspaces.some((w) => w.id === saved)) setWorkspaceIdState(saved);
    } catch {}
  }, [initialWorkspaces]);

  const setWorkspaceId = useCallback((id: string | null) => {
    setWorkspaceIdState(id);
    try {
      if (id) localStorage.setItem(CONTEXT_KEY, id);
      else localStorage.removeItem(CONTEXT_KEY);
    } catch {}
  }, []);

  const refreshWorkspaces = useCallback(async () => {
    const res = await listMyWorkspaces();
    if (res.ok) setWorkspaces(res.data);
  }, []);

  const startNow = useCallback(
    async (target?: string | null) => {
      if (starting) return;
      setStarting(true);
      try {
        const ws = target === undefined ? workspaceId : target;
        const { code } = await createMeeting({ workspaceId: ws ?? undefined });
        router.push(`/meeting/${code}`);
      } catch (e) {
        console.error(e);
        toast({ title: "Couldn't start a meeting", description: "Try again in a moment.", variant: "destructive" });
        setStarting(false);
      }
    },
    [router, starting, toast, workspaceId]
  );

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setPaletteOpen((o) => !o);
      }
      const t = e.target as HTMLElement | null;
      const typing = t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName));
      if (e.key === "/" && !typing && !e.metaKey && !e.ctrlKey) {
        e.preventDefault();
        setPaletteOpen(true);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const value = useMemo<Shell>(
    () => ({
      workspaces,
      stats,
      workspaceId,
      workspace: workspaces.find((w) => w.id === workspaceId) ?? null,
      setWorkspaceId,
      refreshWorkspaces,
      startNow,
      starting,
      openSchedule: () => setScheduleOpen(true),
      openJoin: () => setJoinOpen(true),
      openPalette: () => setPaletteOpen(true),
    }),
    [workspaces, stats, workspaceId, setWorkspaceId, refreshWorkspaces, startNow, starting]
  );

  return (
    <ShellContext.Provider value={value}>
      {children}
      <ScheduleSheet open={scheduleOpen} onOpenChange={setScheduleOpen} />
      <JoinDialog open={joinOpen} onOpenChange={setJoinOpen} />
      <CommandPalette open={paletteOpen} onOpenChange={setPaletteOpen} />
    </ShellContext.Provider>
  );
}

/** Drop into a workspace page so the shell's context follows the URL. */
export function SyncWorkspaceContext({ id }: { id: string }) {
  const { workspaceId, setWorkspaceId, workspaces } = useShell();
  useEffect(() => {
    if (workspaceId !== id && workspaces.some((w) => w.id === id)) setWorkspaceId(id);
  }, [id, workspaceId, setWorkspaceId, workspaces]);
  return null;
}
