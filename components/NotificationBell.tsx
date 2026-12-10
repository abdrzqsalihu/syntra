"use client";

import { Bell } from "lucide-react";
import { useEffect, useState } from "react";

import {
  getUnreadNotificationCount,
  listMyNotifications,
  markAllNotificationsRead,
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
};

export default function NotificationBell() {
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<Notification[]>([]);
  const [unread, setUnread] = useState(0);

  useEffect(() => {
    const poll = () => getUnreadNotificationCount().then(setUnread).catch(() => {});
    poll();
    const t = setInterval(poll, 15000);
    return () => clearInterval(t);
  }, []);

  const onOpenChange = async (next: boolean) => {
    setOpen(next);
    if (next) {
      const rows = await listMyNotifications();
      setItems(rows);
    } else if (unread > 0) {
      await markAllNotificationsRead();
      setUnread(0);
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
        {items.length === 0 && <p className="px-2 py-3 text-center text-sm text-white/60">No notifications yet.</p>}
        {items.map((n) => (
          <DropdownMenuItem key={n.id} className="flex-col items-start gap-0.5 whitespace-normal py-2">
            <p className="text-sm">{(LABELS[n.type] ?? (() => n.type))(n.payload)}</p>
            <p className="text-xs text-white/50">{new Date(n.createdAt).toLocaleString()}</p>
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
