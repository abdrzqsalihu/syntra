"use client";

import { hasAudio, hasVideo, useCall, useCallStateHooks } from "@stream-io/video-react-sdk";
import { ArrowUp, Mic, MicOff, Video, VideoOff, X } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";

import { listMessages, sendMessage } from "@/actions/chat.actions";
import { createNote, listMeetingNotes } from "@/actions/notes.actions";
import { Avatar } from "@/components/ui/bits";
import { clock } from "@/lib/format";
import { dur, ease, enterRow, gsap, prefersReducedMotion } from "@/lib/motion";
import { cn } from "@/lib/utils";

import type { PanelTab } from "./Console";

type Message = { id: string; authorName: string; body: string; createdAt: Date };
type Note = { id: string; type: "note" | "decision"; body: string; authorName: string; createdAt: Date };
const byTime = <T extends { createdAt: Date }>(a: T, b: T) => +new Date(a.createdAt) - +new Date(b.createdAt);

function StateIcon({ on, OnIcon, OffIcon, label }: { on: boolean; OnIcon: typeof Mic; OffIcon: typeof Mic; label: string }) {
  return (
    <span className={cn("grid h-8 w-8 place-items-center rounded-full", on ? "bg-tile text-content-2 ring-1 ring-inset ring-hairline" : "bg-danger/15 text-danger")} aria-label={label}>
      {on ? <OnIcon className="h-3.5 w-3.5" strokeWidth={1.9} /> : <OffIcon className="h-3.5 w-3.5" strokeWidth={1.9} />}
    </span>
  );
}

function People() {
  const { useParticipants, useCallCreatedBy } = useCallStateHooks();
  const participants = useParticipants();
  const createdBy = useCallCreatedBy();
  return (
    <ul className="flex flex-col px-2 py-2">
      {participants.map((p) => {
        const name = p.name || p.userId;
        const audio = hasAudio(p);
        const video = hasVideo(p);
        return (
          <li key={p.sessionId} className="flex items-center gap-3 rounded-2xl px-2.5 py-2.5">
            <span className="relative">
              <Avatar name={name} src={p.image} size={38} />
              {p.isSpeaking && <span className="absolute -inset-[3px] animate-pulse rounded-full ring-2 ring-signal" aria-hidden />}
            </span>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[13.5px] font-bold text-content">
                {name}
                {p.isLocalParticipant && <span className="font-semibold text-content-3"> (You)</span>}
              </span>
              <span className="block text-[12px] text-content-3">{createdBy?.id === p.userId ? "Host" : "Participant"}</span>
            </span>
            <StateIcon on={audio} OnIcon={Mic} OffIcon={MicOff} label={audio ? "Mic on" : "Muted"} />
            <StateIcon on={video} OnIcon={Video} OffIcon={VideoOff} label={video ? "Camera on" : "Camera off"} />
          </li>
        );
      })}
    </ul>
  );
}

function Composer({ value, onChange, onSend, placeholder, busy, multiline }: { value: string; onChange: (v: string) => void; onSend: () => void; placeholder: string; busy: boolean; multiline?: boolean }) {
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        onSend();
      }}
      className="m-3 flex items-end gap-2 rounded-[22px] bg-sunken p-1.5 pl-4 ring-1 ring-inset ring-hairline focus-within:ring-signal/60"
    >
      <textarea
        value={value}
        rows={multiline ? 2 : 1}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && (multiline ? e.metaKey || e.ctrlKey : !e.shiftKey)) {
            e.preventDefault();
            onSend();
          }
        }}
        maxLength={multiline ? 5000 : 2000}
        placeholder={placeholder}
        aria-label={placeholder}
        className="max-h-32 min-h-10 flex-1 resize-none bg-transparent py-2.5 text-[13.5px] text-content outline-none placeholder:text-content-3"
      />
      <button type="submit" disabled={!value.trim() || busy} className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-signal text-signal-on transition-opacity disabled:opacity-30" aria-label="Send">
        <ArrowUp className="h-4 w-4" strokeWidth={2.2} />
      </button>
    </form>
  );
}

function Chat() {
  const call = useCall();
  const meetingId = call?.id;
  const me = call?.currentUserId;
  const { useLocalParticipant } = useCallStateHooks();
  const local = useLocalParticipant();
  const [messages, setMessages] = useState<Message[]>([]);
  const [body, setBody] = useState("");
  const [busy, setBusy] = useState(false);
  const list = useRef<HTMLDivElement>(null);
  const seen = useRef<Set<string>>(new Set());
  const first = useRef(true);

  useEffect(() => {
    if (!meetingId) return;
    let cancelled = false;
    const poll = async () => {
      const rows = await listMessages(meetingId).catch(() => null);
      if (!cancelled && rows) setMessages([...rows].sort(byTime));
    };
    poll();
    const t = setInterval(poll, 3000);
    return () => {
      cancelled = true;
      clearInterval(t);
    };
  }, [meetingId]);

  useLayoutEffect(() => {
    const el = list.current;
    if (!el) return;
    const fresh = messages.filter((m) => !seen.current.has(m.id));
    fresh.forEach((m) => seen.current.add(m.id));
    if (!first.current) fresh.forEach((m) => enterRow(el.querySelector(`[data-msg="${m.id}"]`)));
    first.current = false;
    el.scrollTo({ top: el.scrollHeight, behavior: prefersReducedMotion() ? "auto" : "smooth" });
  }, [messages]);

  const send = async () => {
    if (!meetingId || !body.trim() || busy) return;
    setBusy(true);
    const text = body.trim();
    setBody("");
    try {
      const res = await sendMessage({ meetingId, body: text });
      if (res.ok) setMessages([...(await listMessages(meetingId))].sort(byTime));
      else setBody(text);
    } finally {
      setBusy(false);
    }
  };

  const myName = local?.name;

  return (
    <div className="flex h-full flex-col">
      <div ref={list} className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-3">
        {messages.length === 0 ? (
          <p className="pt-12 text-center text-[13px] text-content-3">No messages yet. Everything said here is saved with the meeting.</p>
        ) : (
          <ol className="flex flex-col gap-3">
            {messages.map((m, i) => {
              const mine = !!myName && m.authorName === myName;
              const cont = i > 0 && messages[i - 1].authorName === m.authorName && +new Date(m.createdAt) - +new Date(messages[i - 1].createdAt) < 120_000;
              return (
                <li key={m.id} data-msg={m.id} className={cn("flex gap-2.5 rounded-xl", mine && "flex-row-reverse", cont && "-mt-1.5")}>
                  {!cont ? <Avatar name={m.authorName} size={28} /> : <span className="w-7 shrink-0" />}
                  <div className={cn("min-w-0 max-w-[82%]", mine && "text-right")}>
                    {!cont && (
                      <p className="mb-1 text-[11.5px] text-content-3">
                        <span className="font-semibold text-content-2">{mine ? "You" : m.authorName}</span> · {clock(m.createdAt)}
                      </p>
                    )}
                    <p
                      className={cn(
                        "inline-block whitespace-pre-wrap break-words rounded-2xl px-3.5 py-2 text-left text-[13px] leading-relaxed",
                        mine ? "rounded-tr-md bg-signal text-signal-on" : "rounded-tl-md bg-sunken text-content ring-1 ring-inset ring-hairline"
                      )}
                    >
                      {m.body}
                    </p>
                  </div>
                </li>
              );
            })}
          </ol>
        )}
      </div>
      {me && <Composer value={body} onChange={setBody} onSend={send} placeholder="Type a message…" busy={busy} />}
    </div>
  );
}

function Notes() {
  const call = useCall();
  const meetingId = call?.id;
  const [notes, setNotes] = useState<Note[] | null>(null);
  const [blocked, setBlocked] = useState(false);
  const [body, setBody] = useState("");
  const [kind, setKind] = useState<"note" | "decision">("note");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!meetingId) return;
    let cancelled = false;
    const poll = async () => {
      const res = await listMeetingNotes(meetingId).catch(() => null);
      if (cancelled) return;
      if (!res || !res.ok) return setBlocked(true);
      setNotes([...res.data].sort(byTime));
    };
    poll();
    const t = setInterval(poll, 5000);
    return () => {
      cancelled = true;
      clearInterval(t);
    };
  }, [meetingId]);

  const save = async () => {
    if (!meetingId || !body.trim() || busy) return;
    setBusy(true);
    try {
      const res = await createNote({ meetingId, body: body.trim(), type: kind });
      if (res.ok) {
        setBody("");
        const list = await listMeetingNotes(meetingId);
        if (list.ok) setNotes([...list.data].sort(byTime));
      }
    } finally {
      setBusy(false);
    }
  };

  if (blocked) return <p className="px-6 pt-12 text-center text-[13px] text-content-3">Notes for this room are kept by its owner. You can still use the chat.</p>;

  return (
    <div className="flex h-full flex-col">
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-3">
        {notes && notes.length === 0 && <p className="pt-12 text-center text-[13px] text-content-3">Notes and decisions written here appear on the meeting page as they happen.</p>}
        <ol className="flex flex-col gap-2">
          {notes?.map((n) => (
            <li key={n.id} className={cn("rounded-2xl p-3", n.type === "decision" ? "bg-gold text-gold-on" : "bg-sunken ring-1 ring-inset ring-hairline")}>
              <p className={cn("flex items-center gap-2 text-[11px] font-semibold", n.type === "decision" ? "text-gold-on/70" : "text-content-3")}>
                {n.type === "decision" ? "Decision" : n.authorName} · <span className="font-mono">{clock(n.createdAt)}</span>
              </p>
              <p className={cn("mt-1 text-[13px] leading-relaxed", n.type === "decision" ? "font-semibold" : "text-content")}>{n.body}</p>
            </li>
          ))}
        </ol>
      </div>
      <div className="flex gap-1 px-4 pt-1">
        {(["note", "decision"] as const).map((k) => (
          <button
            key={k}
            onClick={() => setKind(k)}
            aria-pressed={kind === k}
            className={cn("h-7 rounded-full px-3 text-[12px] font-bold capitalize transition-colors", kind === k ? "bg-content text-canvas" : "text-content-3 hover:text-content")}
          >
            {k}
          </button>
        ))}
      </div>
      <Composer value={body} onChange={setBody} onSend={save} placeholder={kind === "decision" ? "What was decided?" : "Write a note…  ⌘↵"} busy={busy} multiline />
    </div>
  );
}

/** Side panel with segmented tabs; the active pill slides, content shifts in the direction you moved. */
export default function StudioPanel({
  tab,
  onTab,
  onClose,
  showNotes,
  participantCount,
}: {
  tab: PanelTab;
  onTab: (t: PanelTab) => void;
  onClose: () => void;
  showNotes: boolean;
  participantCount: number;
}) {
  const tabs: { id: PanelTab; label: string }[] = [
    { id: "people", label: `People · ${participantCount}` },
    { id: "chat", label: "Chat" },
    ...(showNotes ? [{ id: "notes" as const, label: "Notes" }] : []),
  ];
  const bar = useRef<HTMLDivElement>(null);
  const pill = useRef<HTMLSpanElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const prev = useRef<PanelTab>(tab);

  useLayoutEffect(() => {
    const btn = bar.current?.querySelector<HTMLElement>(`[data-tab="${tab}"]`);
    if (btn && pill.current) {
      const to = { x: btn.offsetLeft, width: btn.offsetWidth };
      if (prefersReducedMotion() || !pill.current.dataset.placed) {
        pill.current.dataset.placed = "1";
        gsap.set(pill.current, to);
      } else gsap.to(pill.current, { ...to, duration: dur.md, ease: ease.move });
    }
    if (body.current && prev.current !== tab && !prefersReducedMotion()) {
      const order = tabs.map((t) => t.id);
      const dir = order.indexOf(tab) > order.indexOf(prev.current) ? 1 : -1;
      gsap.fromTo(body.current, { x: 14 * dir, autoAlpha: 0 }, { x: 0, autoAlpha: 1, duration: dur.md, ease: ease.enter });
    }
    prev.current = tab;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab, participantCount]);

  return (
    <div className="flex h-full flex-col">
      <div className="flex items-center gap-2 p-3">
        <div ref={bar} role="tablist" className="relative flex flex-1 gap-1 rounded-full bg-sunken p-1 ring-1 ring-inset ring-hairline">
          <span ref={pill} className="pointer-events-none absolute left-0 top-1 h-9 rounded-full bg-signal" aria-hidden />
          {tabs.map((t) => (
            <button
              key={t.id}
              data-tab={t.id}
              role="tab"
              aria-selected={tab === t.id}
              onClick={() => onTab(t.id)}
              className={cn("relative z-10 h-9 flex-1 rounded-full text-[12.5px] font-bold transition-colors duration-300", tab === t.id ? "text-signal-on" : "text-content-2 hover:text-content")}
            >
              {t.label}
            </button>
          ))}
        </div>
        <button onClick={onClose} className="grid h-9 w-9 shrink-0 place-items-center rounded-full text-content-3 ring-1 ring-inset ring-hairline hover:text-content" aria-label="Close panel">
          <X className="h-4 w-4" />
        </button>
      </div>
      <div ref={body} className="min-h-0 flex-1" role="tabpanel">
        {tab === "people" && <People />}
        {tab === "chat" && <Chat />}
        {tab === "notes" && showNotes && <Notes />}
      </div>
    </div>
  );
}
