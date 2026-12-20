"use client";

import {
  Check,
  Copy,
  LayoutGrid,
  LogOut,
  MessageSquare,
  Mic,
  MicOff,
  MonitorUp,
  MoreHorizontal,
  NotebookPen,
  PanelRightClose,
  PhoneOff,
  Settings2,
  Smile,
  Users,
  Video,
  X,
} from "lucide-react";
import { useEffect, useState } from "react";

import { BrandTile } from "@/components/brand/DotMark";
import { Avatar } from "@/components/ui/bits";
import { cn } from "@/lib/utils";

import { CHAT, DECISIONS, HOST, MEETING, NOTES, PEOPLE } from "./demo";

/**
 * The meeting room, drawn from the real one (components/studio/Room.tsx):
 * header with the brand tile, title, participant count and running time,
 * the recording tally, the invite pill and Leave; the stage in its own
 * panel; the control bar in three groups with the centre tray sunken; and
 * the 380px side panel with People / Chat / Notes. Always the dark studio
 * surface. Everything is controlled from outside -- the lifecycle story and
 * the room section each drive it -- and nothing reaches a server.
 */

export type KeyId = "layout" | "devices" | "mic" | "camera" | "leave" | "share" | "record" | "react" | "chat" | "notes" | "panel";
export type RoomTab = "people" | "chat" | "notes";

/** The room's running log: notes and the decision in the order they were written. */
const LOG = [
  { kind: "note" as const, ...NOTES[0] },
  { kind: "note" as const, ...NOTES[1] },
  { kind: "decision" as const, ...DECISIONS[0] },
];

export default function RoomScreen({
  compact = false,
  written = 3,
  joined = true,
  asking = false,
  onAdmit,
  onDeny,
  highlight = null,
  tab = "notes",
  onTab,
  live = true,
  fill = false,
  onKey,
}: {
  compact?: boolean;
  /** How many log entries have been written so far (0-3). */
  written?: number;
  /** Has Sam joined the call yet? */
  joined?: boolean;
  /** Is Sam waiting at the door? */
  asking?: boolean;
  onAdmit?: () => void;
  onDeny?: () => void;
  highlight?: KeyId | null;
  tab?: RoomTab;
  onTab?: (t: RoomTab) => void;
  /** Tick the meeting clock. */
  live?: boolean;
  /** Fill the container's height, as the room fills a browser. */
  fill?: boolean;
  /** Make the control keys pressable (the room section's control map). */
  onKey?: (k: KeyId) => void;
}) {
  const [secs, setSecs] = useState(18 * 60 + 4);
  useEffect(() => {
    if (!live) return;
    const t = setInterval(() => setSecs((s) => s + 1), 1000);
    return () => clearInterval(t);
  }, [live]);
  const clock = `${String(Math.floor(secs / 60)).padStart(2, "0")}:${String(secs % 60).padStart(2, "0")}`;

  const people = PEOPLE.filter((p) => joined || p.name !== "Sam Okafor");
  const entries = LOG.slice(0, written);
  // Whoever writes next is the one talking.
  const speaker = LOG[Math.min(written, LOG.length - 1)].who;
  const strip = people.filter((p) => p.name !== speaker);

  return (
    <section className={cn("surface-studio flex flex-col gap-3 bg-canvas p-3 text-content", fill && "h-full")} aria-label={`${MEETING.title} (demo)`}>
      {/* header */}
      <header className="flex items-center gap-3">
        <BrandTile size={40} className="hidden sm:grid" />
        <div className="min-w-0 flex-1">
          <p className="truncate text-[17px] font-bold tracking-head sm:text-[19px]">{MEETING.title}</p>
          <p className="flex items-center gap-2 text-[12px] text-content-3">
            <span>{people.length} participants</span>
            <span className="h-1 w-1 rounded-full bg-content-3" />
            <span className="tnum font-mono">{clock}</span>
          </p>
        </div>
        <span className="flex items-center gap-2 rounded-full bg-danger/15 py-1.5 pl-2 pr-3 text-danger ring-1 ring-inset ring-danger/30">
          <span className="grid h-5 w-5 place-items-center rounded-full bg-white">
            <span className="h-2 w-2 animate-pulse-live rounded-full bg-danger" />
          </span>
          <span className="text-[12px] font-bold">Recording</span>
          {!compact && <span className="tnum font-mono text-[11.5px]">{clock}</span>}
        </span>
        {!compact && (
          <>
            <span className="flex w-[260px] min-w-0 items-center gap-2 rounded-full bg-sheet py-1.5 pl-4 pr-1.5 ring-1 ring-inset ring-hairline">
              <span className="min-w-0 flex-1 truncate font-mono text-[12px] text-content-2">syntra.app/meeting/{MEETING.code}</span>
              <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-signal text-signal-on">
                <Copy className="h-3.5 w-3.5" />
              </span>
            </span>
            <span className="flex h-11 items-center gap-2 rounded-full bg-danger/15 px-4 text-[13px] font-bold text-danger ring-1 ring-inset ring-danger/30">
              <LogOut className="h-4 w-4" /> Leave
            </span>
          </>
        )}
      </header>

      <div className={cn("flex min-h-0 gap-3", fill && "flex-1")}>
        <div className="flex min-w-0 flex-1 flex-col gap-3">
          {/* stage */}
          <div className={cn("relative overflow-hidden rounded-panel bg-sheet p-2 ring-1 ring-inset ring-hairline", fill && !compact && "min-h-0 flex-1")}>
            <div className={cn("grid gap-2", compact ? "aspect-[4/5] grid-rows-[minmax(0,1fr)_96px]" : fill ? "h-full min-h-[360px] grid-cols-[minmax(0,1fr)_176px]" : "h-[440px] grid-cols-[minmax(0,1fr)_176px]")}>
              <Tile name={speaker} speaking big />
              <div className={cn("grid min-h-0 gap-2", compact ? "grid-flow-col auto-cols-fr" : "content-start")}>
                {strip.map((p) => (
                  <Tile key={p.name} name={p.name} muted={p.name === "Daniel Kim"} className={compact ? "" : "aspect-[16/10]"} />
                ))}
              </div>
            </div>

            {/* the knock banner: someone without the invite asks to come in */}
            <div
              className={cn(
                "absolute left-1/2 top-4 z-10 flex -translate-x-1/2 items-center gap-2.5 whitespace-nowrap rounded-full bg-float p-1.5 ring-1 ring-inset ring-hairline-strong transition-[opacity,transform] duration-500 ease-enter",
                asking ? "translate-y-0 opacity-100" : "pointer-events-none -translate-y-3 opacity-0"
              )}
              aria-hidden={!asking}
            >
              <Avatar name="Sam Okafor" size={30} />
              <span className="pr-2">
                <span className="block text-[10.5px] text-content-3">Asking to join</span>
                <span className="block text-[12.5px] font-semibold">Sam Okafor</span>
              </span>
              <button
                type="button"
                tabIndex={asking ? 0 : -1}
                onClick={onDeny}
                disabled={!onDeny}
                aria-label="Deny Sam's request (demo)"
                className="grid h-8 w-8 place-items-center rounded-full bg-danger/15 text-danger transition-[background-color,transform] enabled:hover:bg-danger/25 enabled:active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-danger/60"
              >
                <X className="h-4 w-4" />
              </button>
              <button
                type="button"
                tabIndex={asking ? 0 : -1}
                onClick={onAdmit}
                disabled={!onAdmit}
                aria-label="Let Sam in (demo)"
                className="grid h-8 w-8 place-items-center rounded-full bg-signal text-signal-on transition-[filter,transform] enabled:hover:brightness-110 enabled:active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-signal/60"
              >
                <Check className="h-4 w-4" />
              </button>
            </div>
          </div>

          {/* control bar */}
          <div className="rounded-panel bg-sheet px-3 pb-2.5 pt-3 ring-1 ring-inset ring-hairline lg:px-4" aria-hidden={onKey ? undefined : true} role={onKey ? "radiogroup" : undefined} aria-label={onKey ? "Room controls (demo)" : undefined}>
            {compact ? (
              <div className="flex items-start justify-between gap-1">
                <Key onKey={onKey} id="mic" legend="Mic" lit={highlight} compact>
                  <Mic />
                </Key>
                <Key onKey={onKey} id="camera" legend="Camera" lit={highlight} compact>
                  <Video />
                </Key>
                <Key onKey={onKey} id="react" legend="React" lit={highlight} compact>
                  <Smile />
                </Key>
                <Key onKey={onKey} id="chat" legend="People" lit={highlight} compact>
                  <Users />
                </Key>
                <Key onKey={onKey} id="panel" legend="More" lit={highlight} compact>
                  <MoreHorizontal />
                </Key>
                <Key onKey={onKey} id="leave" legend="Leave" tone="danger" lit={highlight} compact>
                  <PhoneOff />
                </Key>
              </div>
            ) : (
              <div className="grid grid-cols-[1fr_auto_1fr] items-start">
                <div className="flex items-start gap-2">
                  <Key onKey={onKey} id="layout" legend="Layout" lit={highlight}>
                    <LayoutGrid />
                  </Key>
                  <Key onKey={onKey} id="devices" legend="Devices" lit={highlight}>
                    <Settings2 />
                  </Key>
                </div>
                <div className="flex items-start gap-2 rounded-[20px] bg-sunken px-3 pb-2 pt-2 ring-1 ring-inset ring-hairline">
                  <Key onKey={onKey} id="mic" legend="Mic" lit={highlight}>
                    <Mic />
                  </Key>
                  <Key onKey={onKey} id="camera" legend="Camera" lit={highlight}>
                    <Video />
                  </Key>
                  <Key onKey={onKey} id="leave" legend="Leave" tone="danger" lit={highlight}>
                    <PhoneOff />
                  </Key>
                  <Key onKey={onKey} id="share" legend="Share" lit={highlight}>
                    <MonitorUp />
                  </Key>
                  <Key onKey={onKey} id="record" legend="Stop" tone="live" lit={highlight}>
                    <span className="h-3.5 w-3.5 rounded-[4px] bg-danger" />
                  </Key>
                </div>
                <div className="flex items-start justify-end gap-2">
                  <Key onKey={onKey} id="react" legend="React" lit={highlight}>
                    <Smile />
                  </Key>
                  <Key onKey={onKey} id="chat" legend="Chat" tone={tab === "chat" ? "on" : "idle"} lit={highlight}>
                    <MessageSquare />
                  </Key>
                  <Key onKey={onKey} id="notes" legend="Notes" tone={tab === "notes" ? "on" : "idle"} lit={highlight}>
                    <NotebookPen />
                  </Key>
                  <Key onKey={onKey} id="panel" legend="Hide" lit={highlight}>
                    <PanelRightClose />
                  </Key>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* side panel */}
        {!compact && (
          <aside className="flex w-[380px] shrink-0 flex-col overflow-hidden rounded-panel bg-sheet ring-1 ring-inset ring-hairline" aria-label="Side panel (demo)">
            <div className="flex items-center gap-2 p-3">
              <div role="tablist" className="relative flex flex-1 gap-1 rounded-full bg-sunken p-1 ring-1 ring-inset ring-hairline">
                <span
                  aria-hidden
                  className="pointer-events-none absolute bottom-1 top-1 w-[calc((100%-16px)/3)] rounded-full bg-brand/[0.18] ring-1 ring-inset ring-brand/40 transition-transform duration-500"
                  style={{
                    left: 4,
                    transform: `translateX(calc(${["people", "chat", "notes"].indexOf(tab)} * (100% + 4px)))`,
                    transitionTimingFunction: "cubic-bezier(0.77,0,0.175,1)",
                  }}
                />
                {(
                  [
                    ["people", `People · ${people.length}`],
                    ["chat", "Chat"],
                    ["notes", "Notes"],
                  ] as const
                ).map(([id, label]) => (
                  <button
                    key={id}
                    type="button"
                    role="tab"
                    aria-selected={tab === id}
                    onClick={() => onTab?.(id)}
                    disabled={!onTab}
                    className={cn(
                      "relative z-10 flex h-9 flex-1 items-center justify-center rounded-full text-[12.5px] font-bold transition-colors duration-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/60",
                      tab === id ? "text-content" : "text-content-2 enabled:hover:text-content"
                    )}
                  >
                    {label}
                  </button>
                ))}
              </div>
              <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full text-content-3 ring-1 ring-inset ring-hairline" aria-hidden>
                <X className="h-4 w-4" />
              </span>
            </div>

            <div className="min-h-[300px] flex-1 px-3" role="tabpanel">
              {tab === "notes" && (
                <ol className="flex flex-col gap-2">
                  {entries.length === 0 && <li className="pt-12 text-center text-[13px] text-content-3">Notes and decisions written here appear on the meeting page as they happen.</li>}
                  {entries.map((n) => (
                    <li key={n.at} className={cn("mk-arrive rounded-2xl p-3", n.kind === "decision" ? "bg-gold text-gold-on" : "bg-sunken ring-1 ring-inset ring-hairline")}>
                      <p className={cn("flex items-center gap-2 text-[11px] font-semibold", n.kind === "decision" ? "text-gold-on/70" : "text-content-3")}>
                        {n.kind === "decision" ? "Decision" : n.who} · <span className="font-mono">{n.at}</span>
                      </p>
                      <p className={cn("mt-1 text-[13px] leading-relaxed", n.kind === "decision" ? "font-semibold" : "text-content")}>{n.body}</p>
                    </li>
                  ))}
                </ol>
              )}
              {tab === "people" && (
                <ul className="flex flex-col">
                  {people.map((p) => (
                    <li key={p.name} className="flex items-center gap-3 rounded-2xl px-2 py-2.5">
                      <Avatar name={p.name} size={34} />
                      <span className="min-w-0 flex-1 truncate text-[13.5px] font-semibold">{p.name}</span>
                      {p.name === HOST && <span className="rounded-full px-2 py-0.5 text-[10.5px] font-bold bg-brand/20 text-content ring-1 ring-inset ring-brand/30">Host</span>}
                      {p.name === "Daniel Kim" ? <MicOff className="h-4 w-4 text-danger" /> : <Mic className="h-4 w-4 text-content-3" />}
                    </li>
                  ))}
                </ul>
              )}
              {tab === "chat" && (
                <ol className="flex flex-col gap-3">
                  {CHAT.map((m) => (
                    <li key={m.at} className="flex gap-2.5">
                      <Avatar name={m.who} size={28} />
                      <div className="min-w-0">
                        <p className="text-[11.5px] text-content-3">
                          <span className="font-semibold text-content-2">{m.who}</span> · {m.at}
                        </p>
                        <p className="mt-1 w-fit rounded-2xl rounded-tl-md bg-sunken px-3.5 py-2 text-[13px] leading-relaxed ring-1 ring-inset ring-hairline">{m.body}</p>
                      </div>
                    </li>
                  ))}
                </ol>
              )}
            </div>

            {tab === "notes" && (
              <div className="m-3 rounded-[20px] bg-sunken p-1.5 ring-1 ring-inset ring-hairline" aria-hidden>
                <div className="flex gap-1">
                  {(["note", "decision"] as const).map((k) => (
                    <span key={k} className={cn("h-7 rounded-full px-3 text-[12px] font-bold capitalize leading-7 transition-colors", (k === "decision") === (written === 2) ? "bg-content text-canvas" : "text-content-3")}>
                      {k}
                    </span>
                  ))}
                </div>
                <p className="px-2.5 pb-2 pt-2.5 text-[13px] text-content-3">{written === 2 ? "What was decided?" : "Write a note…  ⌘↵"}</p>
              </div>
            )}
          </aside>
        )}
      </div>
    </section>
  );
}

/** Camera-off tile: the room's radial placeholder, an initials disc, the name, and the speaking ring. */
function Tile({ name, speaking, muted, big, className }: { name: string; speaking?: boolean; muted?: boolean; big?: boolean; className?: string }) {
  return (
    <div
      className={cn("relative flex min-h-0 items-center justify-center overflow-hidden rounded-xl", className)}
      style={{ background: "radial-gradient(120% 90% at 50% 40%, rgb(var(--sy-float)) 0%, rgb(var(--sy-tile)) 60%, rgb(var(--sy-sheet)) 100%)" }}
    >
      <span key={name} className="mk-arrive grid place-items-center">
        <Avatar name={name} size={big ? 96 : 40} className="ring-1 ring-white/10" />
      </span>
      <span className="absolute bottom-2 left-2.5 flex items-center gap-1 rounded-full bg-canvas/75 px-2 py-0.5 text-[11px] font-medium">
        {muted && <MicOff className="h-3 w-3 text-danger" />}
        {name}
      </span>
      <span aria-hidden className={cn("pointer-events-none absolute inset-0 rounded-xl ring-2 ring-inset ring-signal transition-opacity duration-500", speaking ? "opacity-100" : "opacity-0")} />
    </div>
  );
}

/** ConsoleKey's face (components/studio/StudioChrome.tsx), inert, able to be lit from outside. */
function Key({
  id,
  legend,
  tone = "idle",
  lit,
  compact,
  onKey,
  children,
}: {
  id: KeyId;
  legend: string;
  tone?: "idle" | "on" | "live" | "danger";
  lit: KeyId | null;
  compact?: boolean;
  onKey?: (k: KeyId) => void;
  children: React.ReactNode;
}) {
  const on = lit === id;
  const Tag = onKey ? "button" : "span";
  return (
    <Tag
      {...(onKey ? { type: "button" as const, role: "radio", "aria-checked": on, "aria-label": legend, onClick: () => onKey(id) } : {})}
      className={cn("group flex shrink-0 flex-col items-center gap-1.5 rounded-2xl", onKey && "cursor-pointer focus-visible:outline-none [&:focus-visible>span:first-child]:outline-brand")}
    >
      <span
        className={cn(
          "grid place-items-center rounded-2xl outline outline-2 outline-offset-[3px] transition-[outline-color,transform] duration-300 [&_svg]:h-[20px] [&_svg]:w-[20px]",
          compact ? "h-11 w-11" : "h-12 w-12",
          on ? "-translate-y-0.5 outline-brand" : "outline-transparent",
          onKey && !on && "group-hover:-translate-y-0.5 group-active:translate-y-0 group-active:scale-95",
          tone === "idle" && "bg-tile text-content ring-1 ring-inset ring-hairline",
          tone === "on" && "bg-brand/15 text-brand ring-1 ring-inset ring-brand/40",
          tone === "live" && "bg-danger/15 text-danger ring-1 ring-inset ring-danger/40",
          tone === "danger" && "bg-danger text-white"
        )}
      >
        {children}
      </span>
      {!compact && <span className={cn("text-[11px] font-semibold leading-none transition-colors", on ? "text-brand" : tone === "live" ? "text-danger" : "text-content-2")}>{legend}</span>}
    </Tag>
  );
}
