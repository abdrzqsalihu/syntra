"use client";

import {
  hasScreenShare,
  ParticipantView,
  useCall,
  useCallStateHooks,
  type StreamVideoParticipant,
} from "@stream-io/video-react-sdk";
import { MonitorUp, Pin, PinOff } from "lucide-react";
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";

import { AvatarStack } from "@/components/ui/bits";
import { mainShare, shareOrder, type LayoutId } from "@/lib/call-layout";
import { cn } from "@/lib/utils";

/**
 * Call layouts. Built on ParticipantView (any participant, any track, any
 * position) instead of only the SDK's two stock layouts, so every option is
 * a genuinely different composition:
 *
 *   gallery       equal tiles that fill the stage, nobody prioritised
 *   stage         a focus tile with people in rows above AND below it
 *   filmstrip     a focus tile with everyone else in one strip underneath
 *   sidebyside    full-height equal columns -- best for 2-4 people
 *   speaker       whoever is talking is large, everyone else in a side rail
 *   presentation  the shared screen takes the stage, faces in a rail
 *   spotlight     one person, full stage, nothing else
 *   compact       small dense tiles for big meetings
 *
 * Every tile renders muted: audio is played once for everybody by
 * <ParticipantsAudio> in the room, so switching layouts or hiding someone
 * never interrupts what you hear. Order is join order (not "who spoke last"),
 * so tiles don't jump around -- only the speaker layout follows the voice.
 * Double-click any tile to pin it as the focus (local to you).
 */
export type { LayoutId };

export const LAYOUT_KEY = "syntra-layout";

type Meta = { id: LayoutId; name: string; hint: string; preview: ReactNode };
const R = ({ x, y, w, h, on }: { x: number; y: number; w: number; h: number; on?: boolean }) => (
  <rect x={x} y={y} width={w} height={h} rx={1.6} className={on ? "fill-brand" : "fill-content/25"} />
);

export const LAYOUTS: Meta[] = [
  {
    id: "gallery",
    name: "Gallery",
    hint: "Everyone equal",
    preview: (
      <>
        <R x={2} y={2} w={14} h={9} />
        <R x={17} y={2} w={14} h={9} />
        <R x={32} y={2} w={14} h={9} />
        <R x={2} y={12} w={14} h={9} />
        <R x={17} y={12} w={14} h={9} />
        <R x={32} y={12} w={14} h={9} />
        <R x={9} y={22} w={14} h={8} />
        <R x={25} y={22} w={14} h={8} />
      </>
    ),
  },
  {
    id: "stage",
    name: "Stage",
    hint: "Rows above and below",
    preview: (
      <>
        <R x={8} y={2} w={10} h={6} />
        <R x={19} y={2} w={10} h={6} />
        <R x={30} y={2} w={10} h={6} />
        <R x={8} y={9} w={32} h={14} on />
        <R x={8} y={24} w={10} h={6} />
        <R x={19} y={24} w={10} h={6} />
        <R x={30} y={24} w={10} h={6} />
      </>
    ),
  },
  {
    id: "filmstrip",
    name: "Filmstrip",
    hint: "Focus with a strip below",
    preview: (
      <>
        <R x={2} y={2} w={44} h={20} on />
        <R x={2} y={23} w={10} h={7} />
        <R x={13} y={23} w={10} h={7} />
        <R x={24} y={23} w={10} h={7} />
        <R x={35} y={23} w={11} h={7} />
      </>
    ),
  },
  {
    id: "sidebyside",
    name: "Side by side",
    hint: "Equal columns",
    preview: (
      <>
        <R x={2} y={2} w={14} h={28} />
        <R x={17} y={2} w={14} h={28} />
        <R x={32} y={2} w={14} h={28} />
      </>
    ),
  },
  {
    id: "speaker",
    name: "Speaker",
    hint: "Follows whoever talks",
    preview: (
      <>
        <R x={2} y={2} w={33} h={28} on />
        <R x={36} y={2} w={10} h={8.5} />
        <R x={36} y={11.75} w={10} h={8.5} />
        <R x={36} y={21.5} w={10} h={8.5} />
      </>
    ),
  },
  {
    id: "presentation",
    name: "Presentation",
    hint: "Shared screen first",
    preview: (
      <>
        <rect x={2} y={2} width={33} height={28} rx={1.6} className="fill-content/10 stroke-brand" strokeWidth={1.2} />
        <R x={6} y={6} w={18} h={2} on />
        <R x={6} y={10} w={24} h={1.6} />
        <R x={6} y={13} w={20} h={1.6} />
        <R x={36} y={2} w={10} h={6.5} />
        <R x={36} y={9.25} w={10} h={6.5} />
        <R x={36} y={16.5} w={10} h={6.5} />
        <R x={36} y={23.75} w={10} h={6.25} />
      </>
    ),
  },
  {
    id: "spotlight",
    name: "Spotlight",
    hint: "One person, full stage",
    preview: (
      <>
        <R x={2} y={2} w={44} h={28} on />
        <rect x={34} y={25} width={10} height={3.4} rx={1.7} className="fill-content/40" />
      </>
    ),
  },
  {
    id: "compact",
    name: "Compact",
    hint: "Dense, for big calls",
    preview: (
      <>
        {Array.from({ length: 24 }).map((_, i) => (
          <R key={i} x={2 + (i % 6) * 7.5} y={2 + Math.floor(i / 6) * 7.2} w={6.6} h={6.2} />
        ))}
      </>
    ),
  },
];

export function LayoutPreview({ id, className }: { id: LayoutId; className?: string }) {
  return (
    <svg viewBox="0 0 48 32" className={cn("block", className)} aria-hidden>
      {LAYOUTS.find((l) => l.id === id)!.preview}
    </svg>
  );
}

/** Participants in a stable order: first time we saw them, not who spoke last. */
function useStableParticipants() {
  const { useParticipants } = useCallStateHooks();
  const participants = useParticipants();
  const order = useRef(new Map<string, number>());
  return useMemo(() => {
    for (const p of participants) if (!order.current.has(p.sessionId)) order.current.set(p.sessionId, order.current.size);
    return [...participants].sort((a, b) => (order.current.get(a.sessionId) ?? 0) - (order.current.get(b.sessionId) ?? 0));
  }, [participants]);
}

/** Last person who spoke (sticky, so the speaker layout doesn't flicker on silence). */
function useLastSpeaker(people: StreamVideoParticipant[]) {
  const [id, setId] = useState<string | null>(null);
  const dominant = people.find((p) => p.isDominantSpeaker && !p.isLocalParticipant);
  useEffect(() => {
    if (dominant) setId(dominant.sessionId);
  }, [dominant]);
  return people.find((p) => p.sessionId === id) ?? null;
}

/** Everyone presenting, and whose screen has the main area. Usually one person; two can start at the same moment. */
function useShares(people: StreamVideoParticipant[]) {
  const [selected, select] = useState<string | null>(null);
  const order = useRef<string[]>([]);
  const shares = people.filter((p) => hasScreenShare(p));
  order.current = shareOrder(order.current, shares.map((p) => p.sessionId));
  const main = mainShare(order.current, selected);
  return { sharer: shares.find((p) => p.sessionId === main) ?? null, others: shares.filter((p) => p.sessionId !== main), select };
}

/** Another shared screen, small: press it to bring it to the main area. */
function ShareTile({ p, onSelect, className }: { p: StreamVideoParticipant; onSelect: () => void; className?: string }) {
  return (
    <div className={cn("relative min-h-0 min-w-0 overflow-hidden rounded-2xl", className)}>
      <ParticipantView participant={p} trackType="screenShareTrack" muteAudio ParticipantViewUI={null} className="!h-full !w-full [&_video]:!object-contain" />
      <button onClick={onSelect} className="absolute inset-0 z-[3] flex items-end rounded-2xl p-2 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand" aria-label={`Show ${p.name || "someone"}'s screen`}>
        <span className="flex max-w-full items-center gap-1.5 rounded-full bg-black/65 px-2 py-1 text-[11px] font-semibold text-white">
          <MonitorUp className="h-3 w-3 shrink-0" /> <span className="truncate">{p.name || "Someone"}&apos;s screen</span>
        </span>
      </button>
    </div>
  );
}

function Tile({ p, screen = false, className, label = true }: { p: StreamVideoParticipant; screen?: boolean; className?: string; label?: boolean }) {
  const call = useCall();
  const pinned = !!p.pin;
  return (
    <div
      className={cn("group/tile relative min-h-0 min-w-0 overflow-hidden rounded-2xl", className)}
      onDoubleClick={() => (pinned ? call?.unpin(p.sessionId) : call?.pin(p.sessionId))}
    >
      <ParticipantView participant={p} trackType={screen ? "screenShareTrack" : "videoTrack"} muteAudio ParticipantViewUI={label ? undefined : null} className={cn("!h-full !w-full", screen && "[&_video]:!object-contain")} />
      {screen && (
        <span className="pointer-events-none absolute left-3 top-3 z-[3] flex items-center gap-1.5 rounded-full bg-black/65 px-2.5 py-1 text-[11.5px] font-semibold text-white">
          <MonitorUp className="h-3.5 w-3.5" /> {p.name || "Someone"} is presenting
        </span>
      )}
      {!screen && (
        <button
          onClick={() => (pinned ? call?.unpin(p.sessionId) : call?.pin(p.sessionId))}
          className={cn(
            "absolute right-2 top-2 z-[3] grid h-7 w-7 place-items-center rounded-full bg-black/60 text-white transition-opacity",
            pinned ? "opacity-100" : "opacity-0 group-hover/tile:opacity-100"
          )}
          aria-label={pinned ? "Unpin" : "Pin as focus"}
          title={pinned ? "Unpin" : "Pin as focus (double-click a tile)"}
        >
          {pinned ? <PinOff className="h-3.5 w-3.5" /> : <Pin className="h-3.5 w-3.5" />}
        </button>
      )}
    </div>
  );
}

/** The best-fitting column count for n equal tiles in a w×h box. */
function useFit(n: number, aspect = 16 / 9) {
  const box = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ w: 1280, h: 720 });
  useLayoutEffect(() => {
    if (!box.current) return;
    const ro = new ResizeObserver(([e]) => setSize({ w: e.contentRect.width, h: e.contentRect.height }));
    ro.observe(box.current);
    return () => ro.disconnect();
  }, []);
  let best = { cols: 1, rows: n, area: 0 };
  for (let cols = 1; cols <= Math.max(1, n); cols++) {
    const rows = Math.ceil(n / cols);
    const w = size.w / cols;
    const h = Math.min(size.h / rows, w / aspect);
    const area = h * h * aspect;
    if (area > best.area) best = { cols, rows, area };
  }
  return { box, cols: best.cols, rows: best.rows };
}

function Grid({ people, share, compact = false }: { people: StreamVideoParticipant[]; share?: StreamVideoParticipant | null; compact?: boolean }) {
  const n = people.length + (share ? 2 : 0);
  const { box, cols, rows } = useFit(Math.max(1, n));
  if (compact) {
    return (
      <div className="h-full overflow-y-auto overscroll-contain">
        <div className="grid gap-2" style={{ gridTemplateColumns: "repeat(auto-fill, minmax(150px, 1fr))" }}>
          {share && <Tile p={share} screen className="col-span-2 row-span-2 aspect-video" />}
          {people.map((p) => (
            <Tile key={p.sessionId} p={p} className="aspect-[4/3]" />
          ))}
        </div>
      </div>
    );
  }
  return (
    <div ref={box} className="grid h-full gap-2" style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))`, gridTemplateRows: `repeat(${rows}, minmax(0, 1fr))` }}>
      {share && <Tile p={share} screen className={cols > 1 ? "col-span-2" : ""} />}
      {people.map((p) => (
        <Tile key={p.sessionId} p={p} />
      ))}
    </div>
  );
}

/** Small tiles in a line. `vertical` is a rail beside the main area on wide screens, and a row under it on phones. */
function Strip({ people, className, vertical = false, first }: { people: StreamVideoParticipant[]; className?: string; vertical?: boolean; first?: ReactNode }) {
  if (!people.length && !first) return null;
  return (
    <div className={cn("flex shrink-0 gap-2 overscroll-contain", vertical ? "overflow-x-auto md:flex-col md:overflow-y-auto md:overflow-x-hidden" : "justify-center overflow-x-auto", className)}>
      {first}
      {people.map((p) => (
        <Tile key={p.sessionId} p={p} className={vertical ? RAIL_TILE : "aspect-video h-full shrink-0"} />
      ))}
    </div>
  );
}

const RAIL_TILE = "aspect-video h-full shrink-0 md:h-auto md:w-full";

export default function CallLayout({ layout }: { layout: LayoutId }) {
  const people = useStableParticipants();
  const speaker = useLastSpeaker(people);
  const { sharer, others: otherShares, select } = useShares(people);
  const pinned = people.find((p) => p.pin) ?? null;
  const firstRemote = people.find((p) => !p.isLocalParticipant) ?? people[0] ?? null;

  if (!people.length) return null;

  // What gets the main area in focus-based layouts: your pin, then a shared screen, then the first other person.
  const focusPerson = pinned ?? firstRemote;
  const focusIsShare = !pinned && !!sharer;
  const others = (exclude: StreamVideoParticipant | null) => people.filter((p) => p.sessionId !== exclude?.sessionId);

  const focusTile = (cls = "") =>
    focusIsShare && sharer ? <Tile p={sharer} screen className={cls} /> : focusPerson ? <Tile p={focusPerson} className={cls} /> : null;
  const rest = focusIsShare ? people : others(focusPerson);

  switch (layout) {
    case "gallery":
      return <Grid people={people} share={sharer} />;

    case "compact":
      return <Grid people={people} share={sharer} compact />;

    case "stage": {
      // Split everyone else into a row above and a row below the focus.
      const top = rest.filter((_, i) => i % 2 === 0);
      const bottom = rest.filter((_, i) => i % 2 === 1);
      const rowH = rest.length > 0 ? "h-[19%] min-h-[64px]" : "hidden";
      return (
        <div className="flex h-full flex-col gap-2">
          {bottom.length > 0 && <Strip people={top} className={rowH} />}
          <div className="min-h-0 flex-1">{focusTile("h-full")}</div>
          <Strip people={bottom.length > 0 ? bottom : top} className={rowH} />
        </div>
      );
    }

    case "filmstrip":
      return (
        <div className="flex h-full flex-col gap-2">
          <div className="min-h-0 flex-1">{focusTile("h-full")}</div>
          <Strip people={rest} className="h-[20%] min-h-[72px]" />
        </div>
      );

    case "sidebyside":
      return (
        <div className="flex h-full flex-col gap-2 overflow-auto sm:flex-row">
          {sharer && <Tile p={sharer} screen className="min-h-[40%] flex-[2] sm:min-w-[40%]" />}
          {people.map((p) => (
            <Tile key={p.sessionId} p={p} className="min-h-[160px] flex-1 sm:min-w-[220px]" />
          ))}
        </div>
      );

    case "speaker": {
      const main = pinned ?? speaker ?? firstRemote;
      return (
        <div className="flex h-full flex-col gap-2 md:flex-row">
          <div className="min-h-0 min-w-0 flex-1">{sharer && !pinned ? <Tile p={sharer} screen className="h-full" /> : main && <Tile p={main} className="h-full" />}</div>
          <Strip people={sharer && !pinned ? people : others(main)} vertical className="h-[22%] md:h-full md:w-[22%] md:min-w-[180px]" />
        </div>
      );
    }

    case "presentation":
      if (!sharer)
        return (
          <div className="flex h-full flex-col gap-2">
            <p className="flex shrink-0 items-center justify-center gap-2 rounded-full bg-black/40 py-1.5 text-[12px] font-semibold text-white/80">
              <MonitorUp className="h-3.5 w-3.5" /> No one is presenting. The shared screen will take this space.
            </p>
            <Grid people={people} />
          </div>
        );
      return (
        <div className="flex h-full flex-col gap-2 md:flex-row">
          <div className="min-h-0 min-w-0 flex-1">
            <Tile p={sharer} screen className="h-full" />
          </div>
          <Strip
            people={people}
            vertical
            first={otherShares.map((p) => (
              <ShareTile key={`${p.sessionId}-screen`} p={p} onSelect={() => select(p.sessionId)} className={RAIL_TILE} />
            ))}
            className="h-[22%] md:h-full md:w-[20%] md:min-w-[170px]"
          />
        </div>
      );

    case "spotlight": {
      const main = pinned ?? (sharer ? null : speaker ?? firstRemote);
      const hidden = people.filter((p) => p.sessionId !== main?.sessionId);
      return (
        <div className="relative h-full">
          {main ? <Tile p={main} className="h-full" /> : sharer && <Tile p={sharer} screen className="h-full" />}
          {hidden.length > 0 && (
            <div className="pointer-events-none absolute bottom-3 right-3 z-[4] flex items-center gap-2 rounded-full bg-black/60 py-1 pl-1 pr-3 text-[12px] font-semibold text-white">
              <AvatarStack people={hidden.map((p) => ({ name: p.name || p.userId, image: p.image }))} max={3} size={22} />+{hidden.length} also here
            </div>
          )}
        </div>
      );
    }
  }
}
