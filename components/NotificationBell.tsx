"use client";

import { Bell, CalendarClock, CheckCheck, Mail, Video } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";

import { getMeetingEmailsEnabled, setMeetingEmailsEnabled } from "@/actions/user-preferences.actions";
import {
  getUnreadNotificationCount,
  listMyNotifications,
  markAllNotificationsRead,
  markNotificationRead,
} from "@/actions/notifications.actions";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

type Notification = {
  id: string;
  type: string;
  payload: Record<string, unknown>;
  readAt: Date | null;
  createdAt: Date;
};

const LABELS: Record<string, (p: Record<string, unknown>) => string> = {
  workspace_invite_accepted: (p) => `${p.email ?? "Someone"} joined your workspace`,
  task_assigned: (p) => `You were assigned "${p.title ?? "a task"}"`,
  new_note: (p) => `New note on "${p.meetingTitle ?? "a meeting"}"`,
  new_decision: (p) => `New decision on "${p.meetingTitle ?? "a meeting"}"`,
  meeting_reminder: (p) => `"${p.meetingTitle ?? "A meeting"}" starts in 15 minutes`,
  meeting_missed: (p) => `You missed "${p.meetingTitle ?? "a meeting"}"`,
  recording_ready: (p) => `Recording ready for "${p.meetingTitle ?? "a meeting"}"`,
  invitation_received: (p) => `You were invited to join ${p.workspaceName ?? "a workspace"} -- check your email`,
};

const ICONS: Record<string, typeof Bell> = {
  meeting_reminder: CalendarClock,
  meeting_missed: Video,
  recording_ready: Video,
  invitation_received: Mail,
};

/** Resolves where clicking a notification should go; null if it has nowhere useful to go. */
function urlFor(n: Notification): string | null {
  const p = n.payload;
  switch (n.type) {
    case "workspace_invite_accepted":
      return typeof p.workspaceId === "string" ? `/workspaces/${p.workspaceId}` : null;
    case "task_assigned":
    case "new_note":
    case "new_decision":
      return typeof p.workspaceId === "string" && typeof p.meetingId === "string"
        ? `/workspaces/${p.workspaceId}/meetings/${p.meetingId}`
        : null;
    case "meeting_reminder":
    case "meeting_missed":
    case "recording_ready":
      return typeof p.meetingUrl === "string" ? p.meetingUrl : null;
    case "invitation_received":
      return "/workspaces";
    default:
      return null;
  }
}

export default function NotificationBell() {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [items, setItems] = useState<Notification[]>([]);
  const [unread, setUnread] = useState(0);
  const [emailsEnabled, setEmailsEnabled] = useState<boolean | null>(null);

  useEffect(() => {
    const poll = () => getUnreadNotificationCount().then(setUnread).catch(() => {});
    poll();
    const t = setInterval(poll, 15000);
    return () => clearInterval(t);
  }, []);

  const onOpenChange = async (next: boolean) => {
    setOpen(next);
    if (next) {
      setLoading(true);
      try {
        const [rows, emailPref] = await Promise.all([listMyNotifications(), getMeetingEmailsEnabled()]);
        setItems(rows);
        setEmailsEnabled(emailPref);
      } catch {
        setItems([]);
      } finally {
        setLoading(false);
      }
    }
  };

  const markAll = async () => {
    await markAllNotificationsRead();
    setItems((prev) => prev.map((n) => ({ ...n, readAt: n.readAt ?? new Date() })));
    setUnread(0);
  };

  const onClickNotification = async (n: Notification) => {
    if (!n.readAt) {
      await markNotificationRead(n.id);
      setItems((prev) => prev.map((i) => (i.id === n.id ? { ...i, readAt: new Date() } : i)));
      setUnread((u) => Math.max(0, u - 1));
    }
    const url = urlFor(n);
    if (!url) return;
    setOpen(false);
    if (url.startsWith("http")) window.location.href = url;
    else router.push(url);
  };

  const toggleEmails = async (enabled: boolean) => {
    setEmailsEnabled(enabled);
    try {
      await setMeetingEmailsEnabled(enabled);
    } catch {
      setEmailsEnabled(!enabled); // revert on failure
    }
  };

  return (
    <DropdownMenu open={open} onOpenChange={onOpenChange}>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="sm" className="relative text-white hover:bg-white/10 hover:text-white" aria-label="Notifications">
          <Bell size={18} />
          {unread > 0 && (
            <span className="absolute right-0 top-0 flex size-4 items-center justify-center rounded-full bg-live text-[10px] font-bold">
              {unread > 9 ? "9+" : unread}
            </span>
          )}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-80 border-gray-900/80 bg-dark-3 text-white">
        <div className="flex items-center justify-between px-2 py-1.5">
          <span className="text-xs font-bold uppercase tracking-wider text-white/50">Notifications</span>
          {unread > 0 && (
            <button
              onClick={markAll}
              className="flex items-center gap-1 text-xs font-semibold text-accent hover:text-white"
            >
              <CheckCheck size={12} /> Mark all read
            </button>
          )}
        </div>

        {loading && <p className="px-2 py-3 text-center text-sm text-white/60">Loading…</p>}
        {!loading && items.length === 0 && (
          <p className="px-2 py-3 text-center text-sm text-white/60">No notifications yet.</p>
        )}
        {!loading &&
          items.map((n) => {
            const Icon = ICONS[n.type] ?? Bell;
            const clickable = urlFor(n) !== null;
            return (
              <DropdownMenuItem
                key={n.id}
                onSelect={(e) => {
                  e.preventDefault();
                  onClickNotification(n);
                }}
                className={`flex items-start gap-2 whitespace-normal py-2 ${clickable ? "cursor-pointer" : "cursor-default"} ${!n.readAt ? "bg-white/[0.03]" : ""}`}
              >
                <Icon size={14} className="mt-0.5 shrink-0 text-white/50" aria-hidden />
                <div className="flex-1">
                  <p className="text-sm">{(LABELS[n.type] ?? (() => n.type))(n.payload)}</p>
                  <p className="text-xs text-white/50">{new Date(n.createdAt).toLocaleString()}</p>
                </div>
                {!n.readAt && <span className="mt-1.5 size-1.5 shrink-0 rounded-full bg-accent" aria-hidden />}
              </DropdownMenuItem>
            );
          })}

        <div className="mt-1 flex items-center justify-between border-t border-white/10 px-2 py-2">
          <span className="text-xs text-white/60">Email me about meetings</span>
          <button
            role="switch"
            aria-checked={emailsEnabled ?? true}
            onClick={() => toggleEmails(!(emailsEnabled ?? true))}
            disabled={emailsEnabled === null}
            className={`h-5 w-9 rounded-full transition-colors ${emailsEnabled === false ? "bg-white/15" : "bg-accent"}`}
          >
            <span
              className={`block size-4 rounded-full bg-white transition-transform ${emailsEnabled === false ? "translate-x-0.5" : "translate-x-4"}`}
            />
          </button>
        </div>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
