"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState, useSyncExternalStore, type ReactNode } from "react";

import {
  getUnreadNotificationCount,
  listMyNotifications,
  markAllNotificationsRead,
  markNotificationRead,
} from "@/actions/notifications.actions";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { usePolling } from "@/hooks/usePolling";
import { clock, dayWord, isSameDay } from "@/lib/format";
import { notificationText, notificationUrl } from "@/lib/notification-text";
import { cn } from "@/lib/utils";

type Notification = {
  id: string;
  type: string;
  payload: Record<string, unknown>;
  readAt: Date | null;
  createdAt: Date;
};

// The shell has two bells (sidebar and top bar, one shown at a time). They
// share one count, fetched by useUnreadCount in AppShell.
let unreadCount = 0;
const bells = new Set<() => void>();
function setUnread(n: number) {
  unreadCount = n;
  bells.forEach((f) => f());
}
const subscribe = (f: () => void) => {
  bells.add(f);
  return () => void bells.delete(f);
};
const fetchUnread = () => getUnreadNotificationCount().then(setUnread);

/** Keeps the bells' count up to date. Mount once. */
export function useUnreadCount() {
  const refresh = usePolling(fetchUnread, 30_000, { onFocus: true });
  useEffect(() => {
    // Message alerts and chat reads elsewhere refresh the count immediately.
    window.addEventListener("syntra-notifications", refresh);
    return () => {
      window.removeEventListener("syntra-notifications", refresh);
      setUnread(0); // the next person to sign in here starts from none
    };
  }, [refresh]);
}

const q = (v: unknown, fallback: string) => (typeof v === "string" && v ? v : fallback);

/** Each notification as a sentence, with the subject set in the reading face. */
function sentence(n: Notification): ReactNode {
  const p = n.payload;
  const t = (s: string) => <span className="text-content">{s}</span>;
  switch (n.type) {
    case "workspace_invite_accepted":
      return <>{t(q(p.email, "Someone"))} joined your workspace</>;
    case "task_assigned":
      return <>You were given {t(q(p.title, "a task"))}</>;
    case "new_note":
      return <>A note was added to {t(q(p.meetingTitle, "a meeting"))}</>;
    case "new_decision":
      return <>A decision was recorded in {t(q(p.meetingTitle, "a meeting"))}</>;
    case "meeting_reminder":
      return <>{t(q(p.meetingTitle, "A meeting"))} starts in 15 minutes</>;
    case "meeting_missed":
      return <>You missed {t(q(p.meetingTitle, "a meeting"))}</>;
    case "recording_ready":
      return <>The recording of {t(q(p.meetingTitle, "a meeting"))} is ready</>;
    case "invitation_received":
      return <>You were invited to {t(q(p.workspaceName, "a workspace"))}. Check your email to accept.</>;
    case "new_message": {
      const count = typeof p.count === "number" ? p.count : 1;
      return (
        <>
          {t(q(p.senderName, "Someone"))} {count > 1 ? `and others sent ${count} messages` : "sent a message"} in {t(q(p.meetingTitle, "a meeting"))}
          {typeof p.preview === "string" && p.preview && <span className="mt-0.5 block truncate text-content-3">“{p.preview}”</span>}
        </>
      );
    }
    default:
      return notificationText(n.type, p);
  }
}

/** Where a notification leads; null if nowhere useful. */
function urlFor(n: Notification): string | null {
  const p = n.payload;
  switch (n.type) {
    case "workspace_invite_accepted":
      return typeof p.workspaceId === "string" ? `/workspaces/${p.workspaceId}/members` : null;
    case "task_assigned":
    case "new_note":
    case "new_decision":
      return typeof p.meetingId === "string" ? `/meetings/${p.meetingId}` : null;
    case "meeting_reminder":
    case "meeting_missed":
    case "recording_ready": {
      // Payloads carry the room URL; a reminder goes to the room, the others to the record.
      const id =
        typeof p.meetingId === "string"
          ? p.meetingId
          : typeof p.meetingUrl === "string"
            ? p.meetingUrl.match(/\/meetings?\/([^/?#\s]+)/)?.[1]
            : undefined;
      if (!id) return null;
      return n.type === "meeting_reminder" ? `/meeting/${id}` : `/meetings/${id}`;
    }
    case "invitation_received":
      return "/workspaces";
    case "new_message":
      return typeof p.meetingId === "string" ? `/meetings/${p.meetingId}#chat` : null;
    default:
      return notificationUrl(n.type, p);
  }
}

/**
 * The notification tray. A short column of dated sentences, newest first,
 * grouped by day with times in the mono margin -- a wire, not an inbox.
 */
export default function NotificationPopover({
  children,
  side = "right",
  align = "end",
  onUnreadChange,
}: {
  children: (unread: number) => ReactNode;
  side?: "right" | "bottom" | "top";
  align?: "start" | "end";
  onUnreadChange?: (n: number) => void;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [items, setItems] = useState<Notification[]>([]);
  const unread = useSyncExternalStore(subscribe, () => unreadCount, () => 0);

  useEffect(() => onUnreadChange?.(unread), [unread, onUnreadChange]);

  const onOpenChange = async (next: boolean) => {
    setOpen(next);
    if (!next) return;
    setLoading(true);
    try {
      setItems(await listMyNotifications());
    } catch {
      setItems([]);
    } finally {
      setLoading(false);
    }
  };

  const markAll = async () => {
    await markAllNotificationsRead();
    setItems((prev) => prev.map((n) => ({ ...n, readAt: n.readAt ?? new Date() })));
    setUnread(0);
  };

  const openItem = async (n: Notification) => {
    if (!n.readAt) {
      markNotificationRead(n.id).catch(() => {});
      setItems((prev) => prev.map((i) => (i.id === n.id ? { ...i, readAt: new Date() } : i)));
      setUnread(Math.max(0, unreadCount - 1));
    }
    const url = urlFor(n);
    if (!url) return;
    setOpen(false);
    if (url.startsWith("http")) window.location.href = url;
    else router.push(url);
  };

  // Group consecutive items by day for the day rules.
  const groups: { day: string; items: Notification[] }[] = [];
  for (const n of items) {
    const last = groups[groups.length - 1];
    if (last && isSameDay(last.items[0].createdAt, n.createdAt)) last.items.push(n);
    else groups.push({ day: dayWord(n.createdAt), items: [n] });
  }

  return (
    <Popover open={open} onOpenChange={onOpenChange}>
      <PopoverTrigger asChild>{children(unread)}</PopoverTrigger>
      <PopoverContent side={side} align={align} className="flex max-h-[min(560px,80vh)] w-[min(380px,calc(100vw-1.5rem))] flex-col">
        <div className="flex items-baseline justify-between border-b border-hairline px-4 pb-3 pt-4">
          <h2 className="text-[16px] font-bold tracking-head">Notifications</h2>
          {unread > 0 && (
            <button onClick={markAll} className="text-[12px] font-semibold text-content-2 hover:text-content hover:underline">
              Mark all read
            </button>
          )}
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-2 py-2">
          {loading && items.length === 0 && <p className="px-2 py-8 text-center text-sm text-content-3">Fetching the wire…</p>}
          {!loading && items.length === 0 && (
            <p className="px-2 py-10 text-center text-sm text-content-3">Nothing new. Reminders, decisions and recordings will turn up here.</p>
          )}
          {groups.map((g) => (
            <section key={g.day + g.items[0].id} className="pb-1">
              <h3 className="px-2 pb-1 pt-2 text-[11px] font-semibold uppercase tracking-[0.06em] text-content-3">{g.day}</h3>
              <ul>
                {g.items.map((n) => {
                  const href = urlFor(n);
                  return (
                    <li key={n.id}>
                      <button
                        onClick={() => openItem(n)}
                        className={cn(
                          "grid w-full grid-cols-[3rem_1fr_0.5rem] items-baseline gap-2 rounded-md px-2 py-2 text-left text-[13px] leading-snug transition-colors",
                          href ? "hover:bg-content/[0.05]" : "cursor-default",
                          n.readAt ? "text-content-3" : "text-content-2"
                        )}
                      >
                        <span className="font-mono text-[10.5px] text-content-3">{clock(n.createdAt)}</span>
                        <span>{sentence(n)}</span>
                        {!n.readAt ? <span className="h-1.5 w-1.5 self-center rounded-full bg-brand" aria-label="Unread" /> : <span />}
                      </button>
                    </li>
                  );
                })}
              </ul>
            </section>
          ))}
        </div>
      </PopoverContent>
    </Popover>
  );
}
