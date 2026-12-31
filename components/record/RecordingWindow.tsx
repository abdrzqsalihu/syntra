"use client";

import { Download, Maximize2, Pause, Play } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";

import { DotMark } from "@/components/brand/DotMark";
import { dur, ease, gsap, prefersReducedMotion } from "@/lib/motion";
import { timecode } from "@/lib/format";
import { cn } from "@/lib/utils";

export type RecordingItem = { id: string; url: string | null; status: string; durationS: number | null; createdAt: Date; parts: number };

const RATES = [1, 1.25, 1.5, 2];

/**
 * The recording is a dark window set into the paper: the room's own surface,
 * framed like a photograph on a page. Custom chrome so it belongs to Syntra
 * -- a hairline scrubber, mono timecode, and controls that recede while it plays.
 */
export function Player({ src, label }: { src: string; label?: string }) {
  const video = useRef<HTMLVideoElement>(null);
  const frame = useRef<HTMLDivElement>(null);
  const chrome = useRef<HTMLDivElement>(null);
  const bigPlay = useRef<HTMLButtonElement>(null);
  const [playing, setPlaying] = useState(false);
  const [t, setT] = useState(0);
  const [d, setD] = useState(0);
  const [rate, setRate] = useState(1);
  const [scrubbing, setScrubbing] = useState(false);
  const idle = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  const toggle = useCallback(() => {
    const v = video.current;
    if (!v) return;
    if (v.paused) v.play().catch(() => {});
    else v.pause();
  }, []);

  // Chrome recedes after a moment of stillness while playing.
  const wake = useCallback(() => {
    if (!chrome.current) return;
    gsap.to(chrome.current, { autoAlpha: 1, y: 0, duration: dur.sm, ease: ease.enter });
    clearTimeout(idle.current);
    if (playing && !scrubbing) {
      idle.current = setTimeout(() => {
        gsap.to(chrome.current, { autoAlpha: 0, y: 6, duration: dur.md, ease: ease.exit });
      }, 2200);
    }
  }, [playing, scrubbing]);

  useEffect(() => {
    wake();
    if (!bigPlay.current) return;
    if (prefersReducedMotion()) {
      gsap.set(bigPlay.current, { autoAlpha: playing ? 0 : 1 });
      return;
    }
    gsap.to(bigPlay.current, playing ? { autoAlpha: 0, scale: 1.15, duration: dur.sm, ease: ease.exit } : { autoAlpha: 1, scale: 1, duration: dur.md, ease: ease.spring });
  }, [playing, wake]);

  const seekFrom = (clientX: number, el: HTMLElement) => {
    const v = video.current;
    if (!v || !d) return;
    const r = el.getBoundingClientRect();
    const ratio = Math.min(1, Math.max(0, (clientX - r.left) / r.width));
    v.currentTime = ratio * d;
    setT(v.currentTime);
  };

  const onKey = (e: React.KeyboardEvent) => {
    const v = video.current;
    if (!v) return;
    if (e.key === " " || e.key === "k") {
      e.preventDefault();
      toggle();
    } else if (e.key === "ArrowRight") v.currentTime = Math.min(d, v.currentTime + 5);
    else if (e.key === "ArrowLeft") v.currentTime = Math.max(0, v.currentTime - 5);
  };

  const pct = d ? (t / d) * 100 : 0;

  return (
    <div
      ref={frame}
      tabIndex={0}
      onKeyDown={onKey}
      onPointerMove={wake}
      className="surface-studio group/player relative overflow-hidden rounded-[18px] bg-sunken outline-none ring-signal/40 focus-visible:ring-2"
      aria-label={label ?? "Recording"}
    >
      <video
        ref={video}
        src={`${src}#t=0.5`}
        preload="metadata"
        playsInline
        onClick={toggle}
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onTimeUpdate={(e) => !scrubbing && setT(e.currentTarget.currentTime)}
        onLoadedMetadata={(e) => setD(e.currentTarget.duration || 0)}
        className="block aspect-video w-full cursor-pointer bg-black object-contain"
      />

      <button
        ref={bigPlay}
        onClick={toggle}
        aria-label="Play"
        className="absolute left-1/2 top-1/2 grid h-[72px] w-[72px] -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full border border-white/25 bg-black/30 text-white transition-[background-color,border-color] duration-300 hover:border-white/60 hover:bg-black/45"
      >
        <Play className="ml-1 h-6 w-6" fill="currentColor" strokeWidth={0} />
      </button>

      <div
        ref={chrome}
        className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/75 via-black/30 to-transparent px-4 pb-3 pt-10 text-white"
      >
        <div
          role="slider"
          aria-label="Seek"
          aria-valuemin={0}
          aria-valuemax={Math.round(d)}
          aria-valuenow={Math.round(t)}
          aria-valuetext={timecode(t)}
          tabIndex={-1}
          className="group/track relative flex h-4 cursor-pointer items-center"
          onPointerDown={(e) => {
            e.currentTarget.setPointerCapture(e.pointerId);
            setScrubbing(true);
            seekFrom(e.clientX, e.currentTarget);
          }}
          onPointerMove={(e) => scrubbing && seekFrom(e.clientX, e.currentTarget)}
          onPointerUp={() => setScrubbing(false)}
        >
          <div className="relative h-px w-full bg-white/25 transition-[height] duration-200 group-hover/track:h-[3px]">
            <div className="absolute inset-y-0 left-0 bg-brand" style={{ width: `${pct}%` }} />
          </div>
          <div
            className="absolute top-1/2 h-3 w-3 -translate-x-1/2 -translate-y-1/2 scale-0 rounded-full bg-white transition-transform duration-200 group-hover/track:scale-100"
            style={{ left: `${pct}%` }}
          />
        </div>
        <div className="mt-1.5 flex items-center gap-3">
          <button onClick={toggle} className="grid h-8 w-8 place-items-center rounded-md hover:bg-white/10" aria-label={playing ? "Pause" : "Play"}>
            {playing ? <Pause className="h-4 w-4" fill="currentColor" strokeWidth={0} /> : <Play className="h-4 w-4" fill="currentColor" strokeWidth={0} />}
          </button>
          <span className="font-mono text-[11px] text-white/85">
            {timecode(t)} <span className="text-white/45">/ {d ? timecode(d) : "--:--"}</span>
          </span>
          <span className="ml-auto" />
          <button
            onClick={() => {
              const next = RATES[(RATES.indexOf(rate) + 1) % RATES.length];
              setRate(next);
              if (video.current) video.current.playbackRate = next;
            }}
            className="h-7 rounded-md px-2 font-mono text-[11px] text-white/80 hover:bg-white/10"
            aria-label={`Playback speed ${rate}×`}
          >
            {rate}×
          </button>
          <a href={src} target="_blank" rel="noopener noreferrer" download className="grid h-8 w-8 place-items-center rounded-md text-white/80 hover:bg-white/10" aria-label="Download">
            <Download className="h-4 w-4" strokeWidth={1.5} />
          </a>
          <button
            onClick={() => frame.current?.requestFullscreen?.()}
            className="grid h-8 w-8 place-items-center rounded-md text-white/80 hover:bg-white/10"
            aria-label="Full screen"
          >
            <Maximize2 className="h-4 w-4" strokeWidth={1.5} />
          </button>
        </div>
      </div>
    </div>
  );
}

/** One take. Stream saves a long recording as several files; pick the part to watch. */
export function TakePlayer({ src, parts, label }: { src: string; parts: number; label?: string }) {
  const [part, setPart] = useState(1);
  if (parts <= 1) return <Player src={src} label={label} />;
  return (
    <div>
      <Player key={part} src={part === 1 ? src : `${src}?part=${part}`} label={`${label ?? "Recording"}, part ${part} of ${parts}`} />
      <div className="mt-3 flex flex-wrap items-center gap-2 text-[12px]">
        {Array.from({ length: parts }, (_, i) => i + 1).map((n) => (
          <button
            key={n}
            onClick={() => setPart(n)}
            aria-pressed={n === part}
            className={cn("h-8 rounded-full px-3 font-semibold transition-colors", n === part ? "bg-content text-canvas" : "bg-tile text-content-3 hover:text-content")}
          >
            Part {n}
          </button>
        ))}
      </div>
    </div>
  );
}

/** Darkroom placeholder: the mark breathing on the studio surface while Stream develops the file. */
export function Developing({ failed = false }: { failed?: boolean }) {
  return (
    <div className="surface-studio grid aspect-video w-full place-items-center overflow-hidden rounded-[18px] bg-sunken">
      <div className="flex flex-col items-center gap-5 text-center">
        <DotMark size={34} animated={!failed} className={failed ? "text-danger/70" : "text-content-2"} />
        <div>
          <p className="text-[17px] font-bold text-content">{failed ? "This take didn't survive." : "Developing the recording."}</p>
          <p className="mt-1.5 text-[13px] text-content-3">{failed ? "Stream couldn't process this one." : "Usually a minute or two after the meeting ends."}</p>
        </div>
      </div>
    </div>
  );
}

export default function RecordingWindow({ recordings }: { recordings: RecordingItem[] }) {
  const takes = recordings.filter((r) => r.status !== "failed" || recordings.length === 1);
  const [index, setIndex] = useState(0);
  const current = takes[Math.min(index, takes.length - 1)];
  if (!current) return null;

  return (
    <div>
      {takes.length > 1 && (
        <div className="mb-3 flex gap-2 text-[12px]">
          {takes.map((r, i) => (
            <button
              key={r.id}
              onClick={() => setIndex(i)}
              className={cn(
                "h-8 rounded-full px-3 font-semibold transition-colors",
                i === index ? "bg-content text-canvas" : "bg-tile text-content-3 hover:text-content"
              )}
            >
              Take {String(i + 1).padStart(2, "0")}
              {r.durationS ? <span className="text-content-3"> · {timecode(r.durationS)}</span> : null}
            </button>
          ))}
        </div>
      )}
      {current.status === "ready" && current.url ? (
        <TakePlayer key={current.id} src={current.url} parts={current.parts} label={`Recording take ${index + 1}`} />
      ) : (
        <Developing failed={current.status === "failed"} />
      )}
    </div>
  );
}
