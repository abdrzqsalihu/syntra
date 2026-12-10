"use client";

import { Building2, Plus } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";

import { createWorkspace, listMyWorkspaces } from "@/actions/workspace.actions";
import Loader from "@/components/Loader";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { useToast } from "@/hooks/use-toast";

type WorkspaceRow = { id: string; name: string; role: string };

export default function WorkspacesPage() {
  const [workspaces, setWorkspaces] = useState<WorkspaceRow[]>();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const { toast } = useToast();

  const load = async () => {
    const res = await listMyWorkspaces();
    if (res.ok) setWorkspaces(res.data);
    else toast({ title: "Could not load workspaces" });
  };

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const create = async () => {
    if (!name.trim()) return;
    setBusy(true);
    try {
      const res = await createWorkspace({ name: name.trim() });
      if (!res.ok) {
        toast({ title: "Could not create workspace" });
        return;
      }
      setOpen(false);
      setName("");
      await load();
    } finally {
      setBusy(false);
    }
  };

  if (!workspaces) return <Loader />;

  return (
    <section className="flex size-full flex-col gap-10 text-white">
      <div className="flex items-center justify-between">
        <h1 className="text-xl font-bold md:text-3xl">Workspaces</h1>
        <Button variant="accent" onClick={() => setOpen(true)}>
          <Plus size={18} /> New workspace
        </Button>
      </div>

      {workspaces.length === 0 ? (
        <p className="border-y border-gray-900/90 py-4 text-center text-sm text-white/70">
          No workspaces yet. Create one to share meeting history with a team.
        </p>
      ) : (
        <div className="grid grid-cols-1 gap-6 md:grid-cols-2 lg:grid-cols-3">
          {workspaces.map((w) => (
            <Link
              key={w.id}
              href={`/workspaces/${w.id}`}
              className="flex flex-col gap-3 rounded-xl border border-gray-900/80 p-6 hover:bg-dark-3/30"
            >
              <Building2 size={22} />
              <div>
                <p className="font-bold">{w.name}</p>
                <p className="text-xs capitalize text-white/60">{w.role}</p>
              </div>
            </Link>
          ))}
        </div>
      )}

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="flex w-full max-w-md flex-col gap-6 border-none bg-dark-3/80 px-10 py-12 text-white">
          <DialogTitle className="text-center text-2xl font-bold">New workspace</DialogTitle>
          <Input
            placeholder="Workspace name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            className="border border-gray-900/80 bg-dark-3/80 focus-visible:ring-0 focus-visible:ring-offset-0"
          />
          <Button variant="accent" disabled={busy || !name.trim()} onClick={create} className="w-full">
            Create
          </Button>
        </DialogContent>
      </Dialog>
    </section>
  );
}
