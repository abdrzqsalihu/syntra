"use client";

import { History, PenLine, TriangleAlert } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";

import { deleteWorkspace, updateWorkspace } from "@/actions/workspace.actions";
import PageSkeleton from "@/components/paper/PageSkeleton";
import { useShell } from "@/components/shell/ShellProvider";
import { Empty, Panel, PanelHeader } from "@/components/ui/bits";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useToast } from "@/hooks/use-toast";
import { clock, dayWord, isSameDay } from "@/lib/format";
import { useEntrance } from "@/lib/motion";
import { useNow } from "@/lib/useNow";

/** Workspace settings: name, the audit log, and deletion behind a typed confirmation. */
export default function WorkspaceSettings({
  id,
  name: initialName,
  role,
  audit,
}: {
  id: string;
  name: string;
  role: "owner" | "admin" | "member";
  audit: { id: string; summary: string; createdAt: Date }[];
}) {
  const router = useRouter();
  const { toast } = useToast();
  const { refreshWorkspaces, setWorkspaceId } = useShell();
  const now = useNow(60_000);
  const scope = useEntrance<HTMLDivElement>([!!now]);
  const [name, setName] = useState(initialName);
  const [saved, setSaved] = useState(initialName);
  const [saving, setSaving] = useState(false);
  const [confirm, setConfirm] = useState("");
  const [deleting, setDeleting] = useState(false);
  const [showAll, setShowAll] = useState(false);
  const canEdit = role === "owner" || role === "admin";

  const rename = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || name.trim() === saved || saving) return;
    setSaving(true);
    try {
      const res = await updateWorkspace({ workspaceId: id, name: name.trim() });
      if (!res.ok) return void toast({ title: "Couldn't rename the workspace", variant: "destructive" });
      setSaved(name.trim());
      await refreshWorkspaces();
      router.refresh();
      toast({ title: "Workspace renamed", description: name.trim() });
    } finally {
      setSaving(false);
    }
  };

  const remove = async () => {
    if (confirm !== saved || deleting) return;
    setDeleting(true);
    try {
      const res = await deleteWorkspace({ workspaceId: id, confirmName: confirm });
      if (!res.ok) return void toast({ title: "Couldn't delete the workspace", variant: "destructive" });
      setWorkspaceId(null);
      await refreshWorkspaces();
      toast({ title: `${saved} was deleted` });
      router.push("/workspaces");
    } finally {
      setDeleting(false);
    }
  };

  if (!now) return <PageSkeleton rows={4} />;
  const entries = showAll ? audit : audit.slice(0, 12);

  return (
    <div ref={scope} className="grid gap-3 xl:grid-cols-[minmax(0,1fr)_420px]">
      <div className="flex flex-col gap-3">
        <Panel data-enter>
          <PanelHeader icon={<PenLine />} title="General" subtitle={canEdit ? "How the workspace appears to members and in invitations" : "Only owners and admins can change this"} />
          <form onSubmit={rename} className="flex flex-wrap items-end gap-3 px-5 pb-5">
            <label className="min-w-[14rem] flex-1">
              <span className="mb-1.5 block text-[12px] font-semibold text-content-2">Workspace name</span>
              <Input value={name} onChange={(e) => setName(e.target.value)} disabled={!canEdit} maxLength={100} />
            </label>
            {canEdit && (
              <Button type="submit" size="lg" disabled={!name.trim() || name.trim() === saved || saving}>
                {saving ? "Saving…" : "Save"}
              </Button>
            )}
          </form>
        </Panel>

        {role === "owner" && (
          <Panel data-enter className="border-danger/30">
            <PanelHeader
              icon={<TriangleAlert />}
              title={<span className="text-danger">Delete workspace</span>}
              subtitle="Everyone loses access immediately, with its records, recordings and tasks."
            />
            <div className="flex flex-wrap items-end gap-3 px-5 pb-5">
              <label className="min-w-[14rem] flex-1">
                <span className="mb-1.5 block text-[12px] font-semibold text-content-2">
                  Type <span className="font-mono text-content">{saved}</span> to confirm
                </span>
                <Input value={confirm} onChange={(e) => setConfirm(e.target.value)} placeholder={saved} className="focus-visible:border-danger focus-visible:ring-danger/20" />
              </label>
              <Button variant="danger-solid" size="lg" disabled={confirm !== saved || deleting} onClick={remove}>
                {deleting ? "Deleting…" : "Delete workspace"}
              </Button>
            </div>
          </Panel>
        )}
      </div>

      {canEdit && (
        <Panel data-enter>
          <PanelHeader icon={<History />} title="Audit log" subtitle="Membership, role and settings changes" />
          {audit.length === 0 ? (
            <Empty icon={<History />} title="No changes recorded yet" className="pb-10" />
          ) : (
            <ol className="px-5 pb-5">
              {entries.map((a, i) => {
                const newDay = i === 0 || !isSameDay(entries[i - 1].createdAt, a.createdAt);
                return (
                  <li key={a.id}>
                    {newDay && <p className="mb-1 mt-4 text-[11px] font-semibold uppercase tracking-[0.06em] text-content-3 first:mt-0">{dayWord(a.createdAt, now)}</p>}
                    <div className="flex gap-3 py-2">
                      <span className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-signal" />
                      <p className="min-w-0 flex-1 text-[13px] leading-relaxed text-content">{a.summary}</p>
                      <span className="shrink-0 font-mono text-[11px] text-content-3">{clock(a.createdAt)}</span>
                    </div>
                  </li>
                );
              })}
              {audit.length > entries.length && (
                <Button variant="soft" size="sm" className="mt-3 w-full" onClick={() => setShowAll(true)}>
                  Show all {audit.length} entries
                </Button>
              )}
            </ol>
          )}
        </Panel>
      )}
    </div>
  );
}
