"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useState, useTransition, type ReactNode } from "react";

import { adminEndTrial, adminGrantTrial, adminRestoreWorkspace, adminRetryEmail, adminRetryWebhook, adminSendTestError, adminSetUserSuspended, adminSetWorkspaceSuspended } from "@/actions/admin.actions";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { useToast } from "@/hooks/use-toast";
import { cn } from "@/lib/utils";

type Done = { ok: true } | { ok: false; message: string };

const NAV = [
  { href: "/admin", label: "Overview" },
  { href: "/admin/users", label: "Users" },
  { href: "/admin/workspaces", label: "Workspaces" },
  { href: "/admin/billing", label: "Billing" },
];

export function AdminNav() {
  const path = usePathname();
  return (
    <nav className="-mx-1 flex min-w-0 gap-1 overflow-x-auto px-1">
      {NAV.map((n) => {
        const active = n.href === "/admin" ? path === "/admin" : path.startsWith(n.href);
        return (
          <Link
            key={n.href}
            href={n.href}
            aria-current={active ? "page" : undefined}
            className={cn(
              "shrink-0 rounded-full px-3 py-1.5 text-[13px] font-semibold transition-colors",
              active ? "bg-brand/[0.14] text-content ring-1 ring-inset ring-brand/25" : "text-content-2 hover:bg-content/[0.06] hover:text-content",
            )}
          >
            {n.label}
          </Link>
        );
      })}
    </nav>
  );
}

function useRun() {
  const { toast } = useToast();
  const router = useRouter();
  const [pending, start] = useTransition();
  const run = (fn: () => Promise<Done>, success: string, after?: () => void) =>
    start(async () => {
      try {
        const r = await fn();
        if (r.ok) {
          toast({ title: success });
          after?.();
          router.refresh();
        } else toast({ title: r.message, variant: "destructive" });
      } catch {
        toast({
          title: "That didn't work",
          description: "Nothing was changed. Try again.",
          variant: "destructive",
        });
      }
    });
  return { run, pending };
}

function Confirm({
  open,
  onOpenChange,
  title,
  body,
  action,
  pending,
  onConfirm,
  children,
  disabled,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  title: string;
  body: ReactNode;
  action: string;
  pending: boolean;
  onConfirm: () => void;
  children?: ReactNode;
  disabled?: boolean;
}) {
  return (
    <Dialog open={open} onOpenChange={(o) => !pending && onOpenChange(o)}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{body}</DialogDescription>
        </DialogHeader>
        {children}
        <DialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)} disabled={pending}>
            Cancel
          </Button>
          <Button variant="danger" onClick={onConfirm} disabled={pending || disabled}>
            {pending ? "Working…" : action}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function UserControls({ userId, name, suspended, trialActive }: { userId: string; name: string; suspended: boolean; trialActive: boolean }) {
  const { run, pending } = useRun();
  const [days, setDays] = useState("7");
  const [reason, setReason] = useState("");
  const [confirm, setConfirm] = useState<"suspend" | "endTrial" | null>(null);
  const n = Number(days);
  const daysValid = Number.isInteger(n) && n >= 1 && n <= 90;
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <span className="w-20 text-[12px] text-content-3">Trial</span>
        <Input value={days} onChange={(e) => setDays(e.target.value)} type="number" min={1} max={90} className="h-8 w-16" aria-label="Trial days" aria-invalid={!daysValid} />
        <span className="text-[12px] text-content-3">days</span>
        <Button size="sm" variant="soft" disabled={pending || !daysValid} onClick={() => run(() => adminGrantTrial(userId, n), trialActive ? "Trial extended" : "Trial granted")}>
          {trialActive ? "Extend trial" : "Grant trial"}
        </Button>
        {trialActive && (
          <Button size="sm" variant="ghost" disabled={pending} onClick={() => setConfirm("endTrial")}>
            End trial
          </Button>
        )}
        {!daysValid && <span className="text-[12px] text-danger">Between 1 and 90 days</span>}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <span className="w-20 text-[12px] text-content-3">Access</span>
        {suspended ? (
          <Button size="sm" variant="soft" disabled={pending} onClick={() => run(() => adminSetUserSuspended(userId, false, ""), "Account restored")}>
            Unsuspend
          </Button>
        ) : (
          <Button size="sm" variant="danger" disabled={pending} onClick={() => setConfirm("suspend")}>
            Suspend…
          </Button>
        )}
      </div>

      <Confirm
        open={confirm === "suspend"}
        onOpenChange={(o) => !o && setConfirm(null)}
        title={`Suspend ${name}?`}
        body="They're signed out of Syntra and can't open meetings or records until you unsuspend them. Nothing is deleted."
        action="Suspend account"
        pending={pending}
        disabled={!reason.trim()}
        onConfirm={() =>
          reason.trim() &&
          run(
            () => adminSetUserSuspended(userId, true, reason.trim()),
            "Account suspended",
            () => setConfirm(null),
          )
        }
      >
        <label className="flex flex-col gap-1.5 text-[12.5px] font-semibold text-content-2">
          Reason, kept in the admin log
          <Input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Abuse report #142" autoFocus />
        </label>
      </Confirm>
      <Confirm
        open={confirm === "endTrial"}
        onOpenChange={(o) => !o && setConfirm(null)}
        title="End the trial now?"
        body={`${name} goes back to their plan's limits straight away. You can grant a new trial later.`}
        action="End trial"
        pending={pending}
        onConfirm={() =>
          run(
            () => adminEndTrial(userId),
            "Trial ended",
            () => setConfirm(null),
          )
        }
      />
    </div>
  );
}

export function WorkspaceControls({ workspaceId, name, suspended, deleted }: { workspaceId: string; name: string; suspended: boolean; deleted: boolean }) {
  const { run, pending } = useRun();
  const [reason, setReason] = useState("");
  const [open, setOpen] = useState(false);
  if (deleted) {
    return (
      <Button size="sm" variant="soft" disabled={pending} onClick={() => run(() => adminRestoreWorkspace(workspaceId), "Workspace restored")}>
        Restore
      </Button>
    );
  }
  if (suspended) {
    return (
      <Button size="sm" variant="soft" disabled={pending} onClick={() => run(() => adminSetWorkspaceSuspended(workspaceId, false, ""), "Workspace restored")}>
        Unsuspend
      </Button>
    );
  }
  return (
    <>
      <Button size="sm" variant="danger" disabled={pending} onClick={() => setOpen(true)}>
        Suspend…
      </Button>
      <Confirm
        open={open}
        onOpenChange={setOpen}
        title={`Suspend ${name}?`}
        body="Its members can't open its meetings or records until you unsuspend it. Nothing is deleted."
        action="Suspend workspace"
        pending={pending}
        disabled={!reason.trim()}
        onConfirm={() =>
          reason.trim() &&
          run(
            () => adminSetWorkspaceSuspended(workspaceId, true, reason.trim()),
            "Workspace suspended",
            () => setOpen(false),
          )
        }
      >
        <label className="flex flex-col gap-1.5 text-left text-[12.5px] font-semibold text-content-2">
          Reason, kept in the admin log
          <Input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Payment dispute" autoFocus />
        </label>
      </Confirm>
    </>
  );
}

export function RetryWebhook({ source, id }: { source: "stream" | "clerk" | "paddle" | "bachs"; id: string }) {
  const { run, pending } = useRun();
  return (
    <Button size="sm" variant="soft" disabled={pending} onClick={() => run(() => adminRetryWebhook(source, id), "Queued for the next run")}>
      Retry
    </Button>
  );
}

export function RetryEmail({ id }: { id: string }) {
  const { run, pending } = useRun();
  return (
    <Button size="sm" variant="soft" disabled={pending} onClick={() => run(() => adminRetryEmail(id), "Queued for the next run")}>
      Retry
    </Button>
  );
}

export function SendTestError() {
  const { run, pending } = useRun();
  return (
    <Button size="sm" variant="soft" disabled={pending} onClick={() => run(() => adminSendTestError(), "Test error sent. Check the function logs, and Sentry if configured.")}>
      {pending ? "Sending…" : "Send a test error"}
    </Button>
  );
}
