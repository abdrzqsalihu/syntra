"use client";

import { useCall } from "@stream-io/video-react-sdk";
import { ArrowUp, Lock, X } from "lucide-react";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";

import { guestNotesState, guestSetNotesVisibility } from "@/actions/guest.actions";
import { createNote, getNotesState, setNotesVisibility, type NotesState } from "@/actions/notes.actions";
import { LinkPreviews, MessageText } from "@/components/chat/MessageText";
import NotesAccess from "@/components/record/NotesAccess";
import { Avatar } from "@/components/ui/bits";
import DesktopAlerts from "@/components/ui/DesktopAlerts";
import { useToast } from "@/hooks/use-toast";
import { usePolling } from "@/hooks/usePolling";
import { clock } from "@/lib/format";
import { dur, ease, enterRow, gsap, prefersReducedMotion } from "@/lib/motion";
import { cn } from "@/lib/utils";

import { useAdmissions } from "./Admissions";
import { useChat } from "./ChatState";
import type { PanelTab } from "./Console";
import { useMeetingInfo } from "./MeetingContext";
import PeoplePanel from "./PeoplePanel";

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

/* ———————————————————————————— chat ———————————————————————————— */

function Chat() {
  const { messages, isMine, send, setVisible } = useChat();
  const { meetingId } = useMeetingInfo();
  const [body, setBody] = useState("");
  const [busy, setBusy] = useState(false);
  const list = useRef<HTMLDivElement>(null);
  const seen = useRef<Set<string>>(new Set());
  const first = useRef(true);
  const atEnd = useRef(true);

  // While this tab is on screen, arriving messages count as read.
  useEffect(() => {
    setVisible(true);
    return () => setVisible(false);
  }, [setVisible]);

  useLayoutEffect(() => {
    const el = list.current;
    if (!el) return;
    const fresh = messages.filter((m) => !seen.current.has(m.id));
    fresh.forEach((m) => seen.current.add(m.id));
    if (!fresh.length) return; // the same messages read again: leave whoever is reading further up where they are
    const follow = first.current || atEnd.current || fresh.some(isMine);
    if (!first.current) fresh.forEach((m) => enterRow(el.querySelector(`[data-msg="${m.id}"]`)));
    if (follow) el.scrollTo({ top: el.scrollHeight, behavior: first.current || prefersReducedMotion() ? "auto" : "smooth" });
    first.current = false;
  }, [messages, isMine]);

  // A preview that arrives late makes its message taller; stay at the end if that's where you were.
  const onPreview = useCallback(() => {
    if (atEnd.current) list.current?.scrollTo({ top: list.current.scrollHeight });
  }, []);

  const submit = async () => {
    const text = body.trim();
    if (!text || busy) return;
    setBusy(true);
    setBody("");
    const ok = await send(text);
    if (!ok) setBody(text);
    setBusy(false);
  };

  return (
    <div className="flex h-full flex-col">
      <DesktopAlerts className="mx-4 mb-1">Get desktop alerts when you&apos;re in another tab</DesktopAlerts>
      <div
        ref={list}
        onScroll={(e) => {
          const el = e.currentTarget;
          atEnd.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
        }}
        className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-3"
      >
        {messages.length === 0 ? (
          <p className="pt-12 text-center text-[13px] text-content-3">No messages yet. Everything said here is saved with the meeting.</p>
        ) : (
          <ol className="flex flex-col gap-3">
            {messages.map((m, i) => {
              const mine = isMine(m);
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
                        mine ? "rounded-tr-md bg-brand/[0.16] text-content ring-1 ring-inset ring-brand/30" : "rounded-tl-md bg-sunken text-content ring-1 ring-inset ring-hairline"
                      )}
                    >
                      <MessageText body={m.body} />
                    </p>
                    <LinkPreviews meetingId={meetingId} messageId={m.id} body={m.body} onSize={onPreview} />
                  </div>
                </li>
              );
            })}
          </ol>
        )}
      </div>
      <Composer value={body} onChange={setBody} onSend={submit} placeholder="Type a message…" busy={busy} />
    </div>
  );
}

/* ———————————————————————————— notes ———————————————————————————— */

function Notes() {
  const call = useCall();
  const { guest } = useMeetingInfo();
  const { toast } = useToast();
  const meetingId = call?.id;
  const [state, setState] = useState<NotesState | null>(null);
  const [missing, setMissing] = useState(false);
  const [body, setBody] = useState("");
  const [kind, setKind] = useState<"note" | "decision">("note");
  const [busy, setBusy] = useState(false);

  const fetchNotes = useCallback(async () => {
    if (!meetingId) return;
    const res = await (guest ? guestNotesState(meetingId) : getNotesState(meetingId)).catch(() => null);
    if (!res || !res.ok) return setMissing(true);
    setMissing(false);
    setState(res.data);
  }, [meetingId, guest]);

  const load = usePolling(fetchNotes, 10_000);

  const save = async () => {
    if (!meetingId || !body.trim() || busy) return;
    setBusy(true);
    try {
      const res = await createNote({ meetingId, body: body.trim(), type: kind });
      if (res.ok) {
        setBody("");
        await load();
      } else toast({ title: "Couldn't save that", variant: "destructive" });
    } finally {
      setBusy(false);
    }
  };

  const saveAccess = async (visibility: NotesState["visibility"], access: string[]) => {
    if (!meetingId) return false;
    const input = { meetingId, visibility, access };
    const res = await (guest ? guestSetNotesVisibility(input) : setNotesVisibility(input));
    if (!res.ok) {
      toast({ title: "Couldn't change who can read the notes", variant: "destructive" });
      return false;
    }
    toast({ title: "Notes access updated" });
    await load();
    return true;
  };

  if (missing) return <p className="px-6 pt-12 text-center text-[13px] text-content-3">Notes for this meeting aren&apos;t available to you.</p>;
  if (!state) return <p className="px-6 pt-12 text-center text-[13px] text-content-3">Loading notes…</p>;

  const notes = [...(state.notes ?? [])].sort((a, b) => +new Date(a.createdAt) - +new Date(b.createdAt));

  return (
    <div className="flex h-full flex-col">
      <div className="flex items-center justify-between gap-2 px-4 pb-2">
        <span className="text-[11.5px] font-semibold text-content-3">Visible to</span>
        <NotesAccess state={state} onSave={saveAccess} />
      </div>

      {!state.canRead ? (
        <div className="flex flex-1 flex-col items-center justify-center px-8 text-center">
          <span className="grid h-12 w-12 place-items-center rounded-full bg-tile ring-1 ring-inset ring-hairline">
            <Lock className="h-5 w-5 text-content-2" />
          </span>
          <p className="mt-4 text-[13.5px] font-bold text-content">These notes are restricted</p>
          <p className="mt-1 text-[12.5px] text-content-3">
            {state.visibility === "host" ? `Only ${state.hostName} can read them.` : `${state.hostName} has shared them with selected people only.`}
          </p>
        </div>
      ) : (
        <>
          <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-2">
            {notes.length === 0 && <p className="pt-12 text-center text-[13px] text-content-3">Notes and decisions written here appear on the meeting page as they happen.</p>}
            <ol className="flex flex-col gap-2">
              {notes.map((n) => (
                <li key={n.id} className={cn("rounded-2xl p-3", n.type === "decision" ? "bg-gold text-gold-on" : "bg-sunken ring-1 ring-inset ring-hairline")}>
                  <p className={cn("flex items-center gap-2 text-[11px] font-semibold", n.type === "decision" ? "text-gold-on/70" : "text-content-3")}>
                    {n.type === "decision" ? "Decision" : n.authorName} · <span className="font-mono">{clock(n.createdAt)}</span>
                  </p>
                  <p className={cn("mt-1 text-[13px] leading-relaxed", n.type === "decision" ? "font-semibold" : "text-content")}>{n.body}</p>
                </li>
              ))}
            </ol>
          </div>
          {state.canWrite ? (
            <>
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
            </>
          ) : (
            <p className="m-3 rounded-2xl bg-sunken px-4 py-3 text-center text-[12px] text-content-3 ring-1 ring-inset ring-hairline">You can read these notes. Workspace members write them.</p>
          )}
        </>
      )}
    </div>
  );
}

/* ———————————————————————————— the panel ———————————————————————————— */

/** Side panel with segmented tabs; the active pill slides, content shifts in the direction you moved. */
export default function StudioPanel({
  tab,
  onTab,
  onClose,
  participantCount,
}: {
  tab: PanelTab;
  onTab: (t: PanelTab) => void;
  onClose: () => void;
  showNotes?: boolean;
  participantCount: number;
}) {
  const { unread } = useChat();
  const waiting = useAdmissions().knocks.filter((k) => k.kind === "waiting").length;
  const tabs: { id: PanelTab; label: string; badge?: number }[] = [
    { id: "people", label: `People · ${participantCount}`, badge: waiting },
    { id: "chat", label: "Chat", badge: unread.length },
    { id: "notes", label: "Notes" },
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
          <span ref={pill} className="pointer-events-none absolute left-0 top-1 h-9 rounded-full bg-brand/[0.18] ring-1 ring-inset ring-brand/40" aria-hidden />
          {tabs.map((t) => (
            <button
              key={t.id}
              data-tab={t.id}
              role="tab"
              aria-selected={tab === t.id}
              onClick={() => onTab(t.id)}
              className={cn("relative z-10 flex h-9 flex-1 items-center justify-center gap-1.5 rounded-full text-[12.5px] font-bold transition-colors duration-300", tab === t.id ? "text-content" : "text-content-2 hover:text-content")}
            >
              {t.label}
              {!!t.badge && tab !== t.id && (
                <span className="grid h-[18px] min-w-[18px] place-items-center rounded-full bg-brand/25 px-1 text-[10px] font-bold text-content">{t.badge > 9 ? "9+" : t.badge}</span>
              )}
            </button>
          ))}
        </div>
        <button onClick={onClose} className="grid h-9 w-9 shrink-0 place-items-center rounded-full text-content-3 ring-1 ring-inset ring-hairline hover:text-content" aria-label="Close panel">
          <X className="h-4 w-4" />
        </button>
      </div>
      <div ref={body} className="min-h-0 flex-1" role="tabpanel">
        {tab === "people" && <PeoplePanel />}
        {tab === "chat" && <Chat />}
        {tab === "notes" && <Notes />}
      </div>
    </div>
  );
}
