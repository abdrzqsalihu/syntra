"use client";

import { MessageSquare, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";

import { markMeetingChatRead } from "@/actions/chat.actions";
import { listUnreadSince } from "@/actions/notifications.actions";
import { Avatar } from "@/components/ui/bits";
import { desktopAlertsAllowed, usePolling } from "@/hooks/usePolling";
import { dur, ease, gsap, prefersReducedMotion } from "@/lib/motion";

type Alert = { key: string; meetingId: string; meetingTitle: string; senderName: string; preview: string; count: number };

const SINCE_KEY = "syntra-alerts-since";
const SHOWN_KEY = "syntra-alerts-shown";
const POLL_MS = 15_000;
const LIFETIME = 8000;

function readShown(): Set<string> {
  try {
    return new Set(JSON.parse(localStorage.getItem(SHOWN_KEY) || "[]"));
  } catch {
    return new Set();
  }
}
function remember(key: string) {
  try {
    const s = [...readShown(), key].slice(-100);
    localStorage.setItem(SHOWN_KEY, JSON.stringify(s));
  } catch {}
}

/**
 * New meeting messages while you're elsewhere in Syntra. The server keeps one
 * grouped notification per meeting ("3 new messages"); this surfaces each
 * update once as a card -- across every open tab, thanks to a shared
 * "already shown" list -- and as a desktop alert when the tab is hidden and
 * you've allowed them. Opening the chat clears it everywhere.
 */
export default function MessageAlerts() {
  const router = useRouter();
  const [alerts, setAlerts] = useState<Alert[]>([]);
  const box = useRef<HTMLDivElement>(null);
  const entered = useRef<Set<string>>(new Set());
  const timers = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map());

  const dismiss = useCallback((key: string) => {
    const el = box.current?.querySelector(`[data-alert="${CSS.escape(key)}"]`);
    const done = () => setAlerts((a) => a.filter((x) => x.key !== key));
    entered.current.delete(key);
    if (el && !prefersReducedMotion()) gsap.to(el, { y: 12, autoAlpha: 0, duration: dur.sm, ease: ease.exit, onComplete: done });
    else done();
  }, []);

  const check = useCallback(async () => {
    let since: string;
    try {
      since = localStorage.getItem(SINCE_KEY) || new Date(Date.now() - 60_000).toISOString();
    } catch {
      since = new Date(Date.now() - 60_000).toISOString();
    }
    const startedAt = new Date().toISOString();
    const rows = await listUnreadSince(since).catch(() => null);
    if (!rows) return; // not reached (just back online, say): ask for the same stretch next time
    try {
      localStorage.setItem(SINCE_KEY, startedAt);
    } catch {}

    const shown = readShown();
    const fresh: Alert[] = [];
    for (const n of rows) {
      if (n.type !== "new_message") continue;
      const p = n.payload as { meetingId?: string; meetingTitle?: string; senderName?: string; preview?: string; count?: number };
      if (!p.meetingId) continue;
      const key = `${n.id}:${new Date(n.createdAt).getTime()}`;
      if (shown.has(key)) continue;
      remember(key);
      fresh.push({ key: p.meetingId, meetingId: p.meetingId, meetingTitle: p.meetingTitle ?? "a meeting", senderName: p.senderName ?? "Someone", preview: p.preview ?? "", count: p.count ?? 1 });
    }
    if (!fresh.length) return;

    window.dispatchEvent(new Event("syntra-notifications"));
    setAlerts((prev) => {
      const next = prev.filter((a) => !fresh.some((f) => f.key === a.key));
      return [...next, ...fresh].slice(-3);
    });
    for (const f of fresh) {
      clearTimeout(timers.current.get(f.key));
      timers.current.set(f.key, setTimeout(() => dismiss(f.key), LIFETIME));
    }

    if (typeof window !== "undefined" && "Notification" in window && Notification.permission === "granted" && document.hidden) {
      const f = fresh[fresh.length - 1];
      try {
        const n = new Notification(`${f.senderName} · ${f.meetingTitle}`, { body: f.count > 1 ? `${f.count} new messages · ${f.preview}` : f.preview, tag: `syntra-msg-${f.meetingId}` });
        n.onclick = () => {
          window.focus();
          router.push(`/meetings/${f.meetingId}#chat`);
          n.close();
        };
      } catch {}
    }
  }, [dismiss, router]);

  usePolling(check, POLL_MS, { onFocus: true, whileHidden: desktopAlertsAllowed });
  useEffect(() => () => timers.current.forEach((x) => clearTimeout(x)), []);

  useLayoutEffect(() => {
    if (!box.current || prefersReducedMotion()) return;
    for (const a of alerts) {
      if (entered.current.has(a.key)) continue;
      entered.current.add(a.key);
      const el = box.current.querySelector(`[data-alert="${CSS.escape(a.key)}"]`);
      if (el) gsap.fromTo(el, { y: 16, autoAlpha: 0 }, { y: 0, autoAlpha: 1, duration: dur.md, ease: ease.enter });
    }
  }, [alerts]);

  if (!alerts.length) return null;

  return (
    <div ref={box} className="fixed bottom-24 right-4 z-[60] flex w-[min(360px,calc(100vw-2rem))] flex-col gap-2 lg:bottom-5 lg:right-5" aria-live="polite">
      {alerts.map((a) => (
        <div key={a.key} data-alert={a.key} className="rounded-[20px] border border-hairline-strong bg-float p-3.5">
          <div className="flex items-start gap-3">
            <Avatar name={a.senderName} size={36} />
            <div className="min-w-0 flex-1">
              <p className="flex items-center gap-1.5 text-[12.5px]">
                <span className="truncate font-bold text-content">{a.senderName}</span>
                {a.count > 1 && <span className="shrink-0 rounded-full px-1.5 text-[10.5px] font-bold bg-brand/20 text-content ring-1 ring-inset ring-brand/30">{a.count} new</span>}
              </p>
              <p className="mt-0.5 line-clamp-2 break-words text-[13px] leading-snug text-content-2">{a.preview}</p>
              <p className="mt-1 flex items-center gap-1 truncate text-[11.5px] text-content-3">
                <MessageSquare className="h-3 w-3 shrink-0" /> {a.meetingTitle}
              </p>
            </div>
            <button onClick={() => dismiss(a.key)} className="grid h-6 w-6 shrink-0 place-items-center rounded-full text-content-3 hover:text-content" aria-label="Dismiss">
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
          <button
            onClick={() => {
              dismiss(a.key);
              markMeetingChatRead(a.meetingId).catch(() => {});
              window.dispatchEvent(new Event("syntra-notifications"));
              router.push(`/meetings/${a.meetingId}#chat`);
            }}
            className="mt-3 h-9 w-full rounded-full bg-signal text-[12.5px] font-bold text-signal-on transition-colors hover:bg-signal/90"
          >
            Open chat
          </button>
        </div>
      ))}
    </div>
  );
}
