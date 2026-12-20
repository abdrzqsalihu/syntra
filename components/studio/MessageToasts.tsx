"use client";

import { MessageSquare, X } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";

import { Avatar } from "@/components/ui/bits";
import { dur, ease, gsap, prefersReducedMotion } from "@/lib/motion";

import { useChat, type ChatMessage } from "./ChatState";

type Card = { key: string; name: string; count: number; preview: string; at: number };
const LIFETIME = 6500;

/**
 * Message toasts while the chat isn't on screen: one card per sender, which
 * updates (count + latest line) instead of stacking when they keep typing.
 * Never shows your own messages, never re-shows one already toasted, and
 * stops entirely once the chat is opened. With permission granted and the
 * tab in the background, a browser notification goes out as well.
 */
export default function MessageToasts({ meetingTitle, onOpenChat }: { meetingTitle: string; onOpenChat: () => void }) {
  const { unread, visible } = useChat();
  const [cards, setCards] = useState<Card[]>([]);
  const seen = useRef<Set<string>>(new Set());
  const timers = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map());
  const hovered = useRef(false);
  const box = useRef<HTMLDivElement>(null);
  const entered = useRef<Set<string>>(new Set());

  const dismiss = (key: string) => {
    const el = box.current?.querySelector(`[data-card="${CSS.escape(key)}"]`);
    const done = () => setCards((c) => c.filter((x) => x.key !== key));
    entered.current.delete(key);
    if (el && !prefersReducedMotion()) gsap.to(el, { x: 24, autoAlpha: 0, duration: dur.sm, ease: ease.exit, onComplete: done });
    else done();
  };

  const schedule = (key: string) => {
    clearTimeout(timers.current.get(key));
    timers.current.set(
      key,
      setTimeout(() => (hovered.current ? schedule(key) : dismiss(key)), LIFETIME)
    );
  };

  useEffect(() => {
    if (visible) {
      setCards([]);
      unread.forEach((m) => seen.current.add(m.id));
      return;
    }
    const fresh = unread.filter((m) => !seen.current.has(m.id));
    if (!fresh.length) return;
    fresh.forEach((m) => seen.current.add(m.id));

    setCards((prev) => {
      const next = [...prev];
      for (const m of fresh) {
        const key = m.authorName;
        const i = next.findIndex((c) => c.key === key);
        const card = { key, name: m.authorName, preview: m.body, at: +new Date(m.createdAt), count: (i >= 0 ? next[i].count : 0) + 1 };
        if (i >= 0) next[i] = card;
        else next.push(card);
      }
      return next.slice(-3);
    });
    fresh.forEach((m) => schedule(m.authorName));
    notifyBrowser(fresh, meetingTitle);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [unread, visible]);

  useEffect(() => () => timers.current.forEach((t) => clearTimeout(t)), []);

  // New cards slide in; updated cards give a small nudge.
  useLayoutEffect(() => {
    if (!box.current || prefersReducedMotion()) return;
    for (const c of cards) {
      const el = box.current.querySelector(`[data-card="${CSS.escape(c.key)}"]`);
      if (!el) continue;
      if (!entered.current.has(c.key)) {
        entered.current.add(c.key);
        gsap.fromTo(el, { x: 28, autoAlpha: 0 }, { x: 0, autoAlpha: 1, duration: dur.md, ease: ease.enter });
      } else gsap.fromTo(el, { scale: 0.98 }, { scale: 1, duration: dur.sm, ease: ease.spring });
    }
  }, [cards]);

  if (!cards.length) return null;

  return (
    <div
      ref={box}
      className="pointer-events-none absolute bottom-4 right-4 z-20 flex w-[min(340px,calc(100%-2rem))] flex-col gap-2"
      aria-live="polite"
      onPointerEnter={() => (hovered.current = true)}
      onPointerLeave={() => (hovered.current = false)}
    >
      {cards.map((c) => (
        <div key={c.key} data-card={c.key} className="pointer-events-auto rounded-[18px] bg-float p-3 ring-1 ring-inset ring-hairline-strong">
          <div className="flex items-start gap-3">
            <Avatar name={c.name} size={34} />
            <div className="min-w-0 flex-1">
              <p className="flex items-center gap-1.5 text-[12px] text-content-3">
                <span className="truncate font-bold text-content">{c.name}</span>
                {c.count > 1 && <span className="shrink-0 rounded-full px-1.5 text-[10.5px] font-bold bg-brand/20 text-content ring-1 ring-inset ring-brand/30">{c.count}</span>}
              </p>
              <p className="mt-0.5 line-clamp-2 break-words text-[13px] leading-snug text-content-2">{c.preview}</p>
              <p className="mt-1 flex items-center gap-1 truncate text-[11px] text-content-3">
                <MessageSquare className="h-3 w-3" /> {meetingTitle}
              </p>
            </div>
            <button onClick={() => dismiss(c.key)} className="grid h-6 w-6 shrink-0 place-items-center rounded-full text-content-3 hover:text-content" aria-label="Dismiss">
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
          <button
            onClick={() => {
              setCards([]);
              onOpenChat();
            }}
            className="mt-2.5 h-8 w-full rounded-full bg-tile text-[12px] font-bold text-content ring-1 ring-inset ring-hairline transition-colors hover:bg-signal hover:text-signal-on hover:ring-signal"
          >
            Reply
          </button>
        </div>
      ))}
    </div>
  );
}

function notifyBrowser(fresh: ChatMessage[], meetingTitle: string) {
  if (typeof window === "undefined" || !("Notification" in window)) return;
  if (Notification.permission !== "granted" || !document.hidden) return;
  const last = fresh[fresh.length - 1];
  const title = fresh.length > 1 ? `${fresh.length} new messages · ${meetingTitle}` : `${last.authorName} · ${meetingTitle}`;
  try {
    const n = new Notification(title, { body: last.body.slice(0, 160), tag: `syntra-chat-${meetingTitle}`, silent: false });
    n.onclick = () => {
      window.focus();
      n.close();
    };
  } catch {
    /* some browsers only allow notifications from a service worker */
  }
}
