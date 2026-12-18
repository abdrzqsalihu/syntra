"use client";

import { useState } from "react";

import {
  changeMemberRole,
  inviteMember,
  listMembers,
  listPendingInvitations,
  removeMember,
  resendInvitation,
  revokeInvitation,
} from "@/actions/workspace.actions";
import { Mail, UserPlus, Users } from "lucide-react";

import { Avatar, Panel, PanelHeader, Pill } from "@/components/ui/bits";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useToast } from "@/hooks/use-toast";
import { relative, shortDate } from "@/lib/format";
import { enterRow, exitRow, useEntrance } from "@/lib/motion";

type Role = "owner" | "admin" | "member";
type Member = { userId: string; name: string; email: string; role: Role; imageUrl: string | null; joinedAt: Date };
type Invite = { id: string; email: string; role: Role; expiresAt: Date };

const ROLE_NOTE: Record<Role, string> = {
  owner: "Owns the workspace",
  admin: "Can invite and manage",
  member: "Can meet and keep records",
};

/**
 * The roster. People are listed like a masthead's staff box: name in the
 * serif, role beside it, the date they joined in the margin. Inviting is
 * a sentence you complete at the top.
 */
export default function WorkspaceMembers({
  id,
  meId,
  myRole,
  initialMembers,
  initialInvites,
}: {
  id: string;
  meId: string;
  myRole: Role;
  initialMembers: Member[];
  initialInvites: Invite[];
}) {
  const { toast } = useToast();
  const [members, setMembers] = useState(initialMembers);
  const [invites, setInvites] = useState(initialInvites);
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<"admin" | "member">("member");
  const [busy, setBusy] = useState(false);
  const [pendingRole, setPendingRole] = useState<{ userId: string; name: string; from: Role; to: "admin" | "member" } | null>(null);
  const [pendingRemoval, setPendingRemoval] = useState<{ userId: string; name: string } | null>(null);
  const [working, setWorking] = useState<string | null>(null);
  const scope = useEntrance<HTMLDivElement>([]);

  const canManage = myRole === "owner" || myRole === "admin";
  const sorted = [...members].sort((a, b) => {
    const rank = { owner: 0, admin: 1, member: 2 } as const;
    return rank[a.role] - rank[b.role] || a.name.localeCompare(b.name);
  });

  const reload = async () => {
    const [m, i] = await Promise.all([listMembers(id), listPendingInvitations(id)]);
    if (m.ok) setMembers(m.data);
    if (i.ok) setInvites(i.data);
  };

  const invite = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!email.trim() || busy) return;
    setBusy(true);
    try {
      const res = await inviteMember({ workspaceId: id, email: email.trim(), role });
      if (!res.ok) {
        toast({ title: "Couldn't send that invitation", description: "Check the address, or whether they're already a member.", variant: "destructive" });
        return;
      }
      setEmail("");
      await reload();
      requestAnimationFrame(() => enterRow(document.querySelector(`[data-invite="${res.data.invitationId}"]`)));
      toast({ title: "Invitation sent", description: `${email.trim()} will get an email.` });
    } finally {
      setBusy(false);
    }
  };

  const confirmRole = async () => {
    if (!pendingRole) return;
    setWorking(pendingRole.userId);
    try {
      const res = await changeMemberRole({ workspaceId: id, userId: pendingRole.userId, role: pendingRole.to });
      if (!res.ok) {
        toast({ title: "Couldn't change that role", variant: "destructive" });
        return;
      }
      setMembers((prev) => prev.map((m) => (m.userId === pendingRole.userId ? { ...m, role: pendingRole.to } : m)));
      toast({ title: `${pendingRole.name} is now ${pendingRole.to === "admin" ? "an admin" : "a member"}` });
    } finally {
      setWorking(null);
      setPendingRole(null);
    }
  };

  const confirmRemove = async () => {
    if (!pendingRemoval) return;
    const target = pendingRemoval;
    setWorking(target.userId);
    try {
      const res = await removeMember({ workspaceId: id, userId: target.userId });
      if (!res.ok) {
        toast({ title: "Couldn't remove them", variant: "destructive" });
        return;
      }
      setPendingRemoval(null);
      await new Promise<void>((done) => exitRow(document.querySelector(`[data-member="${target.userId}"]`), done));
      setMembers((prev) => prev.filter((m) => m.userId !== target.userId));
      toast({ title: `${target.name} was removed` });
    } finally {
      setWorking(null);
    }
  };

  const resend = async (inv: Invite) => {
    setWorking(inv.id);
    try {
      const res = await resendInvitation({ workspaceId: id, invitationId: inv.id });
      if (!res.ok) return toast({ title: "Couldn't resend", variant: "destructive" });
      await reload();
      toast({ title: "Sent again", description: inv.email });
    } finally {
      setWorking(null);
    }
  };

  const revoke = async (inv: Invite) => {
    setWorking(inv.id);
    try {
      const res = await revokeInvitation({ workspaceId: id, invitationId: inv.id });
      if (!res.ok) return toast({ title: "Couldn't withdraw it", variant: "destructive" });
      await new Promise<void>((done) => exitRow(document.querySelector(`[data-invite="${inv.id}"]`), done));
      setInvites((prev) => prev.filter((i) => i.id !== inv.id));
    } finally {
      setWorking(null);
    }
  };

  return (
    <div ref={scope} className="flex flex-col gap-3">
      {canManage && (
        <Panel data-enter className="p-5">
          <div className="flex flex-wrap items-center gap-3">
            <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-content text-canvas">
              <UserPlus className="h-[18px] w-[18px]" strokeWidth={1.9} />
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-[15px] font-bold text-content">Invite people</p>
              <p className="text-[12px] text-content-3">{ROLE_NOTE[role]}. Invitations last 30 days.</p>
            </div>
          </div>
          <form onSubmit={invite} className="mt-4 flex flex-wrap items-center gap-2 rounded-[22px] bg-sunken p-1.5 ring-1 ring-inset ring-hairline focus-within:ring-signal/60">
            <Mail className="ml-3 h-4 w-4 text-content-3" strokeWidth={1.8} />
            <input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="name@company.com"
              aria-label="Email address"
              className="h-9 min-w-[12rem] flex-1 bg-transparent text-[13.5px] text-content outline-none placeholder:text-content-3"
            />
            <Select value={role} onValueChange={(v) => setRole(v as "admin" | "member")}>
              <SelectTrigger variant="inline" className="h-9" aria-label="Role">
                <SelectValue>{role === "admin" ? "Admin" : "Member"}</SelectValue>
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="member">Member</SelectItem>
                <SelectItem value="admin">Admin</SelectItem>
              </SelectContent>
            </Select>
            <Button type="submit" className="h-9" disabled={busy || !email.trim()}>
              {busy ? "Sending…" : "Send invite"}
            </Button>
          </form>
        </Panel>
      )}

      <Panel data-enter>
        <PanelHeader
          icon={<Users />}
          title={
            <span className="flex items-center gap-2">
              Members <Pill>{members.length}</Pill>
            </span>
          }
          subtitle="Everyone who can open this workspace's meetings"
        />
        <div className="hidden grid-cols-[minmax(0,1fr)_9rem_8rem_5rem] gap-4 border-y border-hairline bg-sunken/60 px-5 py-2.5 text-[11px] font-semibold uppercase tracking-[0.06em] text-content-3 sm:grid">
          <span>Person</span>
          <span>Role</span>
          <span>Joined</span>
          <span />
        </div>
        <ul className="px-2 py-2">
          {sorted.map((m) => {
            const canEditRole = canManage && m.role !== "owner" && (myRole === "owner" || m.role !== "admin") && m.userId !== meId;
            const canRemove = canManage && m.role !== "owner" && m.userId !== meId && (myRole === "owner" || m.role !== "admin");
            return (
              <li key={m.userId} data-member={m.userId} className="group/row grid grid-cols-[minmax(0,1fr)_auto] items-center gap-4 overflow-hidden rounded-2xl px-3 py-2.5 transition-colors hover:bg-content/[0.03] sm:grid-cols-[minmax(0,1fr)_9rem_8rem_5rem]">
                <div className="flex min-w-0 items-center gap-3">
                  <Avatar name={m.name} src={m.imageUrl} size={38} />
                  <div className="min-w-0">
                    <p className="truncate text-[13.5px] font-bold text-content">
                      {m.name}
                      {m.userId === meId && <span className="ml-1.5 text-[11.5px] font-semibold text-content-3">You</span>}
                    </p>
                    <p className="truncate text-[12px] text-content-3">{m.email}</p>
                  </div>
                </div>
                <div>
                  {canEditRole ? (
                    <Select value={m.role} onValueChange={(v) => setPendingRole({ userId: m.userId, name: m.name, from: m.role, to: v as "admin" | "member" })}>
                      <SelectTrigger variant="inline" className="h-8 capitalize" aria-label={`Role for ${m.name}`}>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="member">Member</SelectItem>
                        <SelectItem value="admin">Admin</SelectItem>
                      </SelectContent>
                    </Select>
                  ) : (
                    <Pill tone={m.role === "owner" ? "signal" : "neutral"} className="capitalize">
                      {m.role}
                    </Pill>
                  )}
                </div>
                <span className="hidden text-[12.5px] text-content-2 sm:block">{shortDate(m.joinedAt)}</span>
                <span className="hidden justify-end sm:flex">
                  {canRemove && (
                    <button
                      onClick={() => setPendingRemoval({ userId: m.userId, name: m.name })}
                      className="h-8 rounded-full px-3 text-[12px] font-semibold text-content-3 opacity-0 transition-all hover:bg-danger/10 hover:text-danger focus-visible:opacity-100 group-hover/row:opacity-100"
                    >
                      Remove
                    </button>
                  )}
                </span>
              </li>
            );
          })}
        </ul>
      </Panel>

      {invites.length > 0 && (
        <Panel data-enter>
          <PanelHeader icon={<Mail />} title="Pending invitations" subtitle={`${invites.length} waiting for a reply`} />
          <ul className="px-2 pb-2">
            {invites.map((inv) => {
              const expired = new Date(inv.expiresAt).getTime() < Date.now();
              return (
                <li key={inv.id} data-invite={inv.id} className="flex flex-wrap items-center gap-3 overflow-hidden rounded-2xl px-3 py-2.5">
                  <span className="grid h-[38px] w-[38px] shrink-0 place-items-center rounded-full bg-tile ring-1 ring-inset ring-hairline">
                    <Mail className="h-4 w-4 text-content-3" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[13.5px] font-bold text-content">{inv.email}</span>
                    <span className={expired ? "text-[12px] text-warn" : "text-[12px] text-content-3"}>
                      <span className="capitalize">{inv.role}</span> · {expired ? "expired" : `expires ${relative(inv.expiresAt)}`}
                    </span>
                  </span>
                  {canManage && (
                    <span className="flex gap-1.5">
                      <Button variant="soft" size="sm" disabled={working === inv.id} onClick={() => resend(inv)}>
                        Resend
                      </Button>
                      <Button variant="ghost" size="sm" disabled={working === inv.id} onClick={() => revoke(inv)}>
                        Revoke
                      </Button>
                    </span>
                  )}
                </li>
              );
            })}
          </ul>
        </Panel>
      )}

      <Dialog open={pendingRole !== null} onOpenChange={(o) => !o && setPendingRole(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Change {pendingRole?.name}&apos;s role?</DialogTitle>
            <DialogDescription>
              From <span className="capitalize text-content">{pendingRole?.from}</span> to <span className="capitalize text-content">{pendingRole?.to}</span>.{" "}
              {pendingRole && ROLE_NOTE[pendingRole.to]}.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setPendingRole(null)}>
              Keep as is
            </Button>
            <Button onClick={confirmRole} disabled={working !== null}>
              Change role
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={pendingRemoval !== null} onOpenChange={(o) => !o && working === null && setPendingRemoval(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Remove {pendingRemoval?.name}?</DialogTitle>
            <DialogDescription>They lose access to this workspace&apos;s meetings, records, tasks and recordings straight away. What they wrote stays in the records.</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setPendingRemoval(null)} disabled={working !== null}>
              Keep them
            </Button>
            <Button variant="danger-solid" onClick={confirmRemove} disabled={working !== null}>
              {working ? "Removing…" : "Remove"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
