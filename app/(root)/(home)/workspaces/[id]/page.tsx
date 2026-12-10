"use client";

import { CalendarClock, Mail, Plus, UserMinus, Video, X } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import React, { useEffect, useState } from "react";

import { createMeeting } from "@/actions/meeting.actions";
import {
  getWorkspace,
  inviteMember,
  listMembers,
  listPendingInvitations,
  listWorkspaceMeetings,
  removeMember,
  revokeInvitation,
} from "@/actions/workspace.actions";
import Loader from "@/components/Loader";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useToast } from "@/hooks/use-toast";

type Member = { userId: string; name: string; email: string; role: string };
type Invitation = { id: string; email: string; role: string; expiresAt: Date };
type WorkspaceMeeting = { id: string; title: string; scheduledAt: Date | null; endedAt: Date | null };

export default function WorkspaceDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = React.use(params);
  const { toast } = useToast();
  const router = useRouter();

  const [workspace, setWorkspace] = useState<{ name: string; role: string }>();
  const [members, setMembers] = useState<Member[]>([]);
  const [invitations, setInvitations] = useState<Invitation[]>([]);
  const [meetings, setMeetings] = useState<WorkspaceMeeting[]>([]);
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<"admin" | "member">("member");
  const [scheduleTitle, setScheduleTitle] = useState("");
  const [scheduleAt, setScheduleAt] = useState("");
  const [busy, setBusy] = useState(false);
  const [notFound, setNotFound] = useState(false);

  const load = async () => {
    const [ws, memberRes, inviteRes, meetingRes] = await Promise.all([
      getWorkspace(id),
      listMembers(id),
      listPendingInvitations(id),
      listWorkspaceMeetings(id),
    ]);
    if (!ws.ok) {
      setNotFound(true);
      return;
    }
    setWorkspace(ws.data);
    if (memberRes.ok) setMembers(memberRes.data);
    if (inviteRes.ok) setInvitations(inviteRes.data);
    if (meetingRes.ok) setMeetings(meetingRes.data);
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

  const remove = async (userId: string) => {
    const res = await removeMember({ workspaceId: id, userId });
    if (!res.ok) {
      toast({ title: "Could not remove member" });
      return;
    }
    await load();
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

        {meetings.length > 0 && (
          <div className="mt-4 flex flex-col gap-2">
            {meetings.map((m) => (
              <Link
                key={m.id}
                href={`/workspaces/${id}/meetings/${m.id}`}
                className="flex items-center justify-between rounded-lg border border-gray-900/80 px-4 py-3 hover:bg-dark-3/30"
              >
                <div className="flex items-center gap-2">
                  {m.endedAt ? <CalendarClock size={16} /> : <Video size={16} />}
                  <span className="font-semibold">{m.title}</span>
                </div>
                <span className="text-xs text-white/60">
                  {m.scheduledAt ? new Date(m.scheduledAt).toLocaleString() : m.endedAt ? "Ended" : "Not started"}
                </span>
              </Link>
            ))}
          </div>
        )}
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
                <span className="text-xs capitalize text-white/60">{m.role}</span>
                {canManage && m.role !== "owner" && (
                  <Button variant="quiet" size="sm" onClick={() => remove(m.userId)} aria-label={`Remove ${m.name}`}>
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
                  <Button variant="quiet" size="sm" onClick={() => revoke(inv.id)} aria-label={`Revoke invite to ${inv.email}`}>
                    <X size={14} /> Revoke
                  </Button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
