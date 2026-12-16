"use client";

import { ArrowUpRight, Building2, Plus } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";

import { createWorkspace } from "@/actions/workspace.actions";
import { WorkspaceGlyph } from "@/components/ui/bits";
import { useShell, type ShellWorkspace } from "@/components/shell/ShellProvider";
import { Empty, PageHeader, Panel, Pill } from "@/components/ui/bits";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { useToast } from "@/hooks/use-toast";
import { useEntrance } from "@/lib/motion";
import { cn } from "@/lib/utils";

/** All workspaces as cards; the one you're working in is marked. */
export default function WorkspaceShelf({ workspaces, counts, openNew }: { workspaces: ShellWorkspace[]; counts: Record<string, number>; openNew: boolean }) {
  const router = useRouter();
  const { toast } = useToast();
  const { workspaceId, refreshWorkspaces, setWorkspaceId } = useShell();
  const [open, setOpen] = useState(openNew);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const scope = useEntrance<HTMLDivElement>([]);

  useEffect(() => setOpen(openNew), [openNew]);

  const create = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || busy) return;
    setBusy(true);
    try {
      const res = await createWorkspace({ name: name.trim() });
      if (!res.ok) return void toast({ title: "Couldn't create the workspace", variant: "destructive" });
      await refreshWorkspaces();
      setWorkspaceId(res.data.id);
      setOpen(false);
      router.push(`/workspaces/${res.data.id}/members`);
      toast({ title: `${name.trim()} is ready`, description: "Invite the people who should share its meetings." });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div ref={scope} className="mx-auto flex w-full max-w-[1480px] flex-col gap-5">
      <PageHeader
        title="Workspaces"
        subtitle="Shared meeting history, decisions and recordings for each team."
        actions={
          <Button onClick={() => setOpen(true)}>
            <Plus /> New workspace
          </Button>
        }
      />

      {workspaces.length === 0 ? (
        <Panel data-enter>
          <Empty
            icon={<Building2 />}
            title="No workspaces yet"
            body="Create one to share meetings, notes and recordings with your team."
            actions={<Button onClick={() => setOpen(true)}>Create a workspace</Button>}
            className="py-16"
          />
        </Panel>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {workspaces.map((w, i) => {
            const current = workspaceId === w.id;
            return (
              <Panel key={w.id} data-enter as="article" className={cn("group overflow-hidden transition-[border-color,transform] duration-300 hover:-translate-y-0.5 hover:border-hairline-strong", current && "border-signal/50")}>
                <Link href={`/workspaces/${w.id}`} onClick={() => setWorkspaceId(w.id)} className="block p-5">
                  <div className="flex items-start justify-between">
                    <WorkspaceGlyph name={w.name} size={48} />
                    <span className="flex items-center gap-1.5">
                      {current && <Pill tone="signal">Current</Pill>}
                      {i < 9 && <span className="rounded-md border border-hairline-strong px-1.5 font-mono text-[10px] text-content-3">⌘{i + 1}</span>}
                    </span>
                  </div>
                  <h2 className="mt-5 truncate text-[17px] font-bold tracking-head text-content">{w.name}</h2>
                  <p className="mt-1 text-[12.5px] capitalize text-content-3">{w.role}</p>
                  <div className="mt-5 flex items-center justify-between border-t border-hairline pt-4">
                    <span className="text-[12.5px] font-semibold text-content-2">
                      {counts[w.id] ?? 0} {(counts[w.id] ?? 0) === 1 ? "meeting" : "meetings"}
                    </span>
                    <span className="grid h-8 w-8 place-items-center rounded-full ring-1 ring-inset ring-hairline text-content-3 transition-colors group-hover:bg-signal group-hover:text-signal-on group-hover:ring-signal">
                      <ArrowUpRight className="h-4 w-4" />
                    </span>
                  </div>
                </Link>
              </Panel>
            );
          })}
          <button
            data-enter
            onClick={() => setOpen(true)}
            className="flex min-h-[220px] flex-col items-center justify-center gap-3 rounded-panel border border-dashed border-hairline-strong text-content-3 transition-colors hover:border-signal hover:text-content"
          >
            <span className="grid h-12 w-12 place-items-center rounded-full bg-tile ring-1 ring-inset ring-hairline">
              <Plus className="h-5 w-5" />
            </span>
            <span className="text-[13.5px] font-bold">Create a workspace</span>
          </button>
        </div>
      )}

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <form onSubmit={create} className="grid gap-5">
            <DialogHeader>
              <DialogTitle>Create a workspace</DialogTitle>
              <DialogDescription>Name it after the team or project. You&apos;ll invite people next.</DialogDescription>
            </DialogHeader>
            <Input autoFocus value={name} onChange={(e) => setName(e.target.value)} maxLength={100} placeholder="e.g. Design team" aria-label="Workspace name" />
            <DialogFooter>
              <Button type="button" variant="ghost" onClick={() => setOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={!name.trim() || busy}>
                {busy ? "Creating…" : "Create workspace"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
