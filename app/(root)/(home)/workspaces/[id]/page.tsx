"use client";

import { CalendarClock, CheckSquare, History, Mail, MessageSquare, Plus, RefreshCw, ShieldAlert, Trash2, UserMinus, Users, Video, X } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import React, { useEffect, useState } from "react";

import { createMeeting } from "@/actions/meeting.actions";
import {
  changeMemberRole,
  deleteWorkspace,
  getWorkspace,
  getWorkspaceActivity,
  inviteMember,
  listAuditLog,
  listMembers,
  listPendingInvitations,
  listWorkspaceMeetings,
  removeMember,
  resendInvitation,
  revokeInvitation,
  type ActivityItem,
} from "@/actions/workspace.actions";
import Loader from "@/components/Loader";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import WorkspaceSearch from "@/components/WorkspaceSearch";
import { useToast } from "@/hooks/use-toast";
import { deriveMeetingStatus, meetingStatusLabel, sortMeetingsForDisplay } from "@/lib/meeting-status";

type Member = { userId: string; name: string; email: string; role: string };
type Invitation = { id: string; email: string; role: string; expiresAt: Date };
type WorkspaceMeeting = {
  id: string;
  title: string;
  createdAt: Date;
  scheduledAt: Date | null;
  startedAt: Date | null;
  endedAt: Date | null;
  cancelledAt: Date | null;
};
type AuditRow = { id: string; summary: string; createdAt: Date };

export default function WorkspaceDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = React.use(params);
  const { toast } = useToast();
  const router = useRouter();

  const [workspace, setWorkspace] = useState<{ name: string; role: string }>();
  const [members, setMembers] = useState<Member[]>([]);
  const [invitations, setInvitations] = useState<Invitation[]>([]);
  const [meetings, setMeetings] = useState<WorkspaceMeeting[]>([]);
  const [activity, setActivity] = useState<ActivityItem[]>([]);
  const [auditRows, setAuditRows] = useState<AuditRow[]>([]);
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<"admin" | "member">("member");
  const [scheduleTitle, setScheduleTitle] = useState("");
  const [scheduleAt, setScheduleAt] = useState("");
  const [busy, setBusy] = useState(false);
  const [notFound, setNotFound] = useState(false);
  const [confirmDeleteName, setConfirmDeleteName] = useState("");
  const [pendingRoleChange, setPendingRoleChange] = useState<{ userId: string; name: string; from: string; to: "admin" | "member" } | null>(null);
  const [resendingId, setResendingId] = useState<string | null>(null);
  const [pendingRemoval, setPendingRemoval] = useState<{ userId: string; name: string } | null>(null);
  const [removing, setRemoving] = useState(false);

  const load = async () => {
    const [ws, memberRes, inviteRes, meetingRes, activityRes] = await Promise.all([
      getWorkspace(id),
      listMembers(id),
      listPendingInvitations(id),
      listWorkspaceMeetings(id),
      getWorkspaceActivity(id),
    ]);
    if (!ws.ok) {
      setNotFound(true);
      return;
    }
    setWorkspace(ws.data);
    if (memberRes.ok) setMembers(memberRes.data);
    if (inviteRes.ok) setInvitations(inviteRes.data);
    if (meetingRes.ok) setMeetings(meetingRes.data);
    if (activityRes.ok) setActivity(activityRes.data);
    if (ws.data.role === "owner" || ws.data.role === "admin") {
      const auditRes = await listAuditLog(id);
      if (auditRes.ok) setAuditRows(auditRes.data);
    }
  };

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  const invite = async () => {
    if (!email.trim()) return;
    setBusy(true);
    try {
      const res = await inviteMember({ workspaceId: id, email: email.trim(), role });
      if (!res.ok) {
        toast({ title: "Could not send invitation" });
        return;
      }
      setEmail("");
      await load();
      toast({ title: "Invitation sent" });
    } finally {
      setBusy(false);
    }
  };

  const confirmRemoveMember = async () => {
    if (!pendingRemoval || removing) return;
    setRemoving(true);
    try {
      const res = await removeMember({ workspaceId: id, userId: pendingRemoval.userId });
      if (!res.ok) {
        toast({ title: "Could not remove member", description: "Please try again." });
        return;
      }
      setMembers((prev) => prev.filter((m) => m.userId !== pendingRemoval.userId));
      toast({ title: `${pendingRemoval.name} was removed` });
      setPendingRemoval(null);
    } finally {
      setRemoving(false);
    }
  };

  const confirmRoleChange = async () => {
    if (!pendingRoleChange) return;
    const { userId, to } = pendingRoleChange;
    setBusy(true);
    try {
      const res = await changeMemberRole({ workspaceId: id, userId, role: to });
      if (!res.ok) {
        toast({ title: "Could not change role" });
        return;
      }
      setMembers((prev) => prev.map((m) => (m.userId === userId ? { ...m, role: to } : m)));
      toast({ title: "Role updated" });
    } finally {
      setBusy(false);
      setPendingRoleChange(null);
    }
  };

  const resend = async (invitationId: string) => {
    setResendingId(invitationId);
    try {
      const res = await resendInvitation({ workspaceId: id, invitationId });
      if (!res.ok) {
        toast({ title: "Could not resend invitation" });
        return;
      }
      await load();
      toast({ title: "Invitation resent" });
    } finally {
      setResendingId(null);
    }
  };

  const startInstant = async () => {
    setBusy(true);
    try {
      const meetingId = await createMeeting({ workspaceId: id });
      router.push(`/meeting/${meetingId}`);
    } catch {
      toast({ title: "Could not start the meeting" });
    } finally {
      setBusy(false);
    }
  };

  const schedule = async () => {
    if (!scheduleTitle.trim() || !scheduleAt) return;
    setBusy(true);
    try {
      await createMeeting({
        workspaceId: id,
        description: scheduleTitle.trim(),
        startsAt: new Date(scheduleAt).toISOString(),
      });
      setScheduleTitle("");
      setScheduleAt("");
      await load();
      toast({ title: "Meeting scheduled" });
    } catch {
      toast({ title: "Could not schedule the meeting" });
    } finally {
      setBusy(false);
    }
  };

  const revoke = async (invitationId: string) => {
    const res = await revokeInvitation({ workspaceId: id, invitationId });
    if (!res.ok) {
      toast({ title: "Could not revoke invitation" });
      return;
    }
    await load();
  };

  const confirmDeleteWorkspace = async () => {
    if (!workspace || confirmDeleteName !== workspace.name) return;
    setBusy(true);
    try {
      const res = await deleteWorkspace({ workspaceId: id, confirmName: confirmDeleteName });
      if (!res.ok) {
        toast({ title: "Could not delete workspace" });
        return;
      }
      router.push("/workspaces");
    } finally {
      setBusy(false);
    }
  };

  if (notFound)
    return <p className="text-center text-sm text-white/70">Workspace not found.</p>;
  if (!workspace) return <Loader />;

  const canManage = workspace.role === "owner" || workspace.role === "admin";

  return (
    <section className="flex size-full flex-col gap-10 text-white">
      <div>
        <h1 className="text-xl font-bold md:text-3xl">{workspace.name}</h1>
        <p className="mt-1 text-sm capitalize text-white/60">Your role: {workspace.role}</p>
      </div>

      <div className="max-w-xl">
        <WorkspaceSearch workspaceId={id} />
      </div>

      <div>
        <h2 className="mb-3 flex items-center gap-1.5 text-sm font-bold uppercase tracking-wider text-white/50">
          <History size={14} /> Recent activity
        </h2>
        <div className="flex flex-col gap-2">
          {activity.length === 0 && <p className="text-sm text-white/60">Nothing yet -- start a meeting below.</p>}
          {activity.map((item) => {
            const meetingId = item.kind === "meeting" ? item.id : item.kind === "member" ? null : item.meetingId;
            const content = (
              <>
                {item.kind === "meeting" && <Video size={14} className="shrink-0" />}
                {item.kind === "task" && <CheckSquare size={14} className="shrink-0" />}
                {(item.kind === "note" || item.kind === "decision") && <MessageSquare size={14} className="shrink-0" />}
                {item.kind === "member" && <Users size={14} className="shrink-0" />}
                <span className="rounded bg-white/10 px-1.5 py-0.5 text-[10px] uppercase text-white/60">{item.kind}</span>
                <span className="truncate">{item.title}</span>
                <span className="ml-auto shrink-0 text-xs text-white/50">{new Date(item.at).toLocaleString()}</span>
              </>
            );
            const rowClass = "flex items-center gap-2 rounded-lg border border-gray-900/80 px-4 py-2.5 text-sm hover:bg-dark-3/30";
            return meetingId ? (
              <Link key={`${item.kind}-${item.id}`} href={`/workspaces/${id}/meetings/${meetingId}`} className={rowClass}>
                {content}
              </Link>
            ) : (
              <div key={`${item.kind}-${item.id}`} className={rowClass.replace(" hover:bg-dark-3/30", "")}>
                {content}
              </div>
            );
          })}
        </div>
      </div>

      <div>
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-sm font-bold uppercase tracking-wider text-white/50">Meetings</h2>
          <Button variant="accent" size="sm" disabled={busy} onClick={startInstant}>
            <Video size={14} /> Start instant meeting
          </Button>
        </div>

        <div className="flex flex-col gap-2 sm:flex-row">
          <Input
            placeholder="Meeting title"
            value={scheduleTitle}
            onChange={(e) => setScheduleTitle(e.target.value)}
            className="border border-gray-900/80 bg-dark-3/80 focus-visible:ring-0 focus-visible:ring-offset-0"
          />
          <input
            type="datetime-local"
            value={scheduleAt}
            onChange={(e) => setScheduleAt(e.target.value)}
            className="rounded-md border border-gray-900/80 bg-dark-3/80 px-3 text-sm text-white"
          />
          <Button variant="quiet" disabled={busy || !scheduleTitle.trim() || !scheduleAt} onClick={schedule}>
            <Plus size={14} /> Schedule
          </Button>
        </div>

        {meetings.length > 0 &&
          (() => {
            const sorted = sortMeetingsForDisplay(meetings);
            const upcoming = sorted.filter((m) => {
              const s = deriveMeetingStatus(m);
              return s === "live" || s === "scheduled";
            });
            const previous = sorted.filter((m) => {
              const s = deriveMeetingStatus(m);
              return s === "ended" || s === "cancelled";
            });

            const row = (m: WorkspaceMeeting) => {
              const status = deriveMeetingStatus(m);
              return (
                <Link
                  key={m.id}
                  href={`/workspaces/${id}/meetings/${m.id}`}
                  className="flex items-center justify-between rounded-lg border border-gray-900/80 px-4 py-3 hover:bg-dark-3/30"
                >
                  <div className="flex items-center gap-2">
                    {status === "ended" || status === "cancelled" ? <CalendarClock size={16} /> : <Video size={16} />}
                    <span className="font-semibold">{m.title}</span>
                  </div>
                  <span className="flex items-center gap-2 text-xs text-white/60">
                    {m.scheduledAt && status === "scheduled" && new Date(m.scheduledAt).toLocaleString()}
                    <span
                      className={`rounded px-1.5 py-0.5 text-[10px] uppercase ${
                        status === "cancelled" ? "bg-white/5 text-white/40" : status === "live" ? "bg-live/20 text-live" : "bg-white/10 text-white/60"
                      }`}
                    >
                      {meetingStatusLabel(status)}
                    </span>
                  </span>
                </Link>
              );
            };

            return (
              <div className="mt-4 flex flex-col gap-5">
                {upcoming.length > 0 && (
                  <div>
                    <p className="mb-2 text-[11px] font-bold uppercase tracking-wider text-white/40">Upcoming</p>
                    <div className="flex flex-col gap-2">{upcoming.map(row)}</div>
                  </div>
                )}
                {previous.length > 0 && (
                  <div>
                    <p className="mb-2 text-[11px] font-bold uppercase tracking-wider text-white/40">Previous</p>
                    <div className="flex flex-col gap-2">{previous.map(row)}</div>
                  </div>
                )}
              </div>
            );
          })()}
      </div>

      <div>
        <h2 className="mb-3 text-sm font-bold uppercase tracking-wider text-white/50">Members</h2>
        <div className="flex flex-col gap-2">
          {members.map((m) => (
            <div
              key={m.userId}
              className="flex items-center justify-between rounded-lg border border-gray-900/80 px-4 py-3"
            >
              <div>
                <p className="font-semibold">{m.name}</p>
                <p className="text-xs text-white/60">{m.email}</p>
              </div>
              <div className="flex items-center gap-3">
                {canManage && m.role !== "owner" && (workspace.role === "owner" || m.role !== "admin") ? (
                  <select
                    value={m.role}
                    onChange={(e) =>
                      setPendingRoleChange({ userId: m.userId, name: m.name, from: m.role, to: e.target.value as "admin" | "member" })
                    }
                    className="rounded-md border border-gray-900/80 bg-dark-3/80 px-2 py-1 text-xs capitalize"
                    aria-label={`Change role for ${m.name}`}
                  >
                    <option value="member">Member</option>
                    <option value="admin">Admin</option>
                  </select>
                ) : (
                  <span className="text-xs capitalize text-white/60">{m.role}</span>
                )}
                {canManage && m.role !== "owner" && (
                  <Button
                    variant="quiet"
                    size="sm"
                    onClick={() => setPendingRemoval({ userId: m.userId, name: m.name })}
                    aria-label={`Remove ${m.name}`}
                  >
                    <UserMinus size={16} />
                  </Button>
                )}
              </div>
            </div>
          ))}
        </div>
      </div>

      {canManage && (
        <div>
          <h2 className="mb-3 text-sm font-bold uppercase tracking-wider text-white/50">Invite a member</h2>
          <div className="flex flex-col gap-2 sm:flex-row">
            <Input
              placeholder="Email address"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="border border-gray-900/80 bg-dark-3/80 focus-visible:ring-0 focus-visible:ring-offset-0"
            />
            <select
              value={role}
              onChange={(e) => setRole(e.target.value as "admin" | "member")}
              className="rounded-md border border-gray-900/80 bg-dark-3/80 px-3 text-sm"
            >
              <option value="member">Member</option>
              <option value="admin">Admin</option>
            </select>
            <Button variant="accent" disabled={busy || !email.trim()} onClick={invite}>
              <Mail size={16} /> Invite
            </Button>
          </div>

          {invitations.length > 0 && (
            <div className="mt-4 flex flex-col gap-2">
              {invitations.map((inv) => (
                <div
                  key={inv.id}
                  className="flex items-center justify-between rounded-lg border border-gray-900/80 px-4 py-2 text-sm"
                >
                  <span>
                    {inv.email} <span className="text-white/50">({inv.role})</span>
                  </span>
                  <div className="flex items-center gap-1">
                    <Button
                      variant="quiet"
                      size="sm"
                      disabled={resendingId === inv.id}
                      onClick={() => resend(inv.id)}
                      aria-label={`Resend invite to ${inv.email}`}
                    >
                      <RefreshCw size={14} className={resendingId === inv.id ? "animate-spin" : ""} /> Resend
                    </Button>
                    <Button variant="quiet" size="sm" onClick={() => revoke(inv.id)} aria-label={`Revoke invite to ${inv.email}`}>
                      <X size={14} /> Revoke
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {canManage && auditRows.length > 0 && (
        <div>
          <h2 className="mb-3 flex items-center gap-1.5 text-sm font-bold uppercase tracking-wider text-white/50">
            <History size={14} /> Audit log
          </h2>
          <div className="flex flex-col gap-1.5">
            {auditRows.map((a) => (
              <div key={a.id} className="flex items-center justify-between rounded-lg border border-gray-900/80 px-4 py-2 text-xs">
                <span>{a.summary}</span>
                <span className="shrink-0 pl-4 text-white/50">{new Date(a.createdAt).toLocaleString()}</span>
              </div>
            ))}
          </div>
        </div>
      )}

      {workspace.role === "owner" && (
        <div className="rounded-xl border border-live/30 p-6">
          <h2 className="mb-3 flex items-center gap-1.5 text-sm font-bold uppercase tracking-wider text-live">
            <ShieldAlert size={14} /> Danger zone
          </h2>
          <p className="mb-3 text-sm text-white/70">
            Type <span className="font-mono font-bold">{workspace.name}</span> to delete this workspace. This cannot be undone.
          </p>
          <div className="flex flex-col gap-2 sm:flex-row">
            <Input
              value={confirmDeleteName}
              onChange={(e) => setConfirmDeleteName(e.target.value)}
              placeholder={workspace.name}
              className="border border-gray-900/80 bg-dark-3/80 focus-visible:ring-0 focus-visible:ring-offset-0"
            />
            <Button
              variant="quiet"
              className="text-live hover:text-live"
              disabled={busy || confirmDeleteName !== workspace.name}
              onClick={confirmDeleteWorkspace}
            >
              <Trash2 size={14} /> Delete workspace
            </Button>
          </div>
        </div>
      )}

      <Dialog open={pendingRoleChange !== null} onOpenChange={(next) => !next && setPendingRoleChange(null)}>
        <DialogContent className="flex w-full max-w-md flex-col gap-4 border-none bg-dark-3/80 px-10 py-10 text-white">
          <DialogTitle className="text-xl font-bold">Change role</DialogTitle>
          {pendingRoleChange && (
            <p className="text-sm text-white/70">
              Change <span className="font-semibold text-white">{pendingRoleChange.name}</span> from{" "}
              <span className="capitalize">{pendingRoleChange.from}</span> to{" "}
              <span className="font-semibold capitalize text-white">{pendingRoleChange.to}</span>?
            </p>
          )}
          <div className="flex justify-end gap-2">
            <Button variant="quiet" onClick={() => setPendingRoleChange(null)} disabled={busy}>
              Cancel
            </Button>
            <Button variant="accent" onClick={confirmRoleChange} disabled={busy}>
              Confirm
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={pendingRemoval !== null} onOpenChange={(next) => !next && !removing && setPendingRemoval(null)}>
        <DialogContent className="flex w-full max-w-md flex-col gap-4 border-none bg-dark-3/80 px-10 py-10 text-white">
          <DialogTitle className="flex items-center gap-2 text-xl font-bold">
            <UserMinus size={18} className="text-live" /> Remove member
          </DialogTitle>
          {pendingRemoval && (
            <p className="text-sm text-white/70">
              Remove <span className="font-semibold text-white">{pendingRemoval.name}</span> from this workspace? They will immediately
              lose access to its meetings, notes, tasks and recordings.
            </p>
          )}
          <div className="flex justify-end gap-2">
            <Button variant="quiet" onClick={() => setPendingRemoval(null)} disabled={removing}>
              Cancel
            </Button>
            <Button variant="quiet" className="text-live hover:text-live" onClick={confirmRemoveMember} disabled={removing}>
              {removing ? "Removing…" : "Remove"}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </section>
  );
}
