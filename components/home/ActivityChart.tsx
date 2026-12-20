"use client";

import { useLayoutEffect, useMemo, useRef, useState } from "react";

import type { MyMeeting } from "@/actions/library.actions";
import { durationWords, startOfDay } from "@/lib/format";
import { dur, ease, gsap, prefersReducedMotion } from "@/lib/motion";
import { cn } from "@/lib/utils";

type Range = 7 | 14 | 30;

/**
 * Minutes spent in meetings per day, as rounded bars on a quiet grid -- a
 * two related tones rather than a mix of purples: days with meetings sit in
 * a Soft Violet tint, today is solid Soft Violet, and only the bar you
 * point at lifts to Electric Violet with a floating readout. Bars grow in on load and when the range changes.
 */
export default function ActivityChart({ meetings, now }: { meetings: MyMeeting[]; now: Date }) {
  const [range, setRange] = useState<Range>(14);
  const [hover, setHover] = useState<number | null>(null);
  const svg = useRef<SVGSVGElement>(null);

  const days = useMemo(() => {
    const start = startOfDay(now).getTime() - (range - 1) * 86_400_000;
    const out = Array.from({ length: range }, (_, i) => ({ date: new Date(start + i * 86_400_000), minutes: 0, count: 0 }));
    for (const m of meetings) {
      if (!m.startedAt) continue;
      const s = new Date(m.startedAt).getTime();
      const idx = Math.floor((startOfDay(new Date(s)).getTime() - start) / 86_400_000);
      if (idx < 0 || idx >= range) continue;
      const e = m.endedAt ? new Date(m.endedAt).getTime() : now.getTime();
      out[idx].minutes += Math.max(0, (e - s) / 60_000);
      out[idx].count += 1;
    }
    return out;
  }, [meetings, now, range]);

  const max = Math.max(60, ...days.map((d) => d.minutes));
  const total = days.reduce((s, d) => s + d.minutes, 0);
  const meetingsTotal = days.reduce((s, d) => s + d.count, 0);
  const W = 640;
  const H = 180;
  const gap = range > 14 ? 4 : 8;
  const bw = (W - gap * (range - 1)) / range;

  useLayoutEffect(() => {
    if (!svg.current || prefersReducedMotion()) return;
    const bars = svg.current.querySelectorAll("[data-bar]");
    // clearProps: an interrupted tween (Strict Mode runs this twice) must not leave a stray transform that lifts the bars out of the chart
    const tw = gsap.fromTo(bars, { scaleY: 0 }, { scaleY: 1, transformOrigin: "50% 100%", duration: dur.lg, ease: ease.enter, stagger: 0.025, clearProps: "transform" });
    return () => {
      tw.kill();
      gsap.set(bars, { clearProps: "transform" });
    };
  }, [range]);

  const h = hover !== null ? days[hover] : null;

  return (
    <div>
      <div className="flex flex-wrap items-end justify-between gap-3 px-5">
        <div>
          <p className="text-[26px] font-bold leading-none tracking-head text-content">{durationWords(Math.round(total * 60))}</p>
          <p className="mt-1.5 text-[12px] text-content-3">
            in {meetingsTotal} {meetingsTotal === 1 ? "meeting" : "meetings"} over the last {range} days
          </p>
        </div>
        <div className="flex items-center gap-1 rounded-full bg-sunken p-1 ring-1 ring-inset ring-hairline" role="radiogroup" aria-label="Range">
          {([7, 14, 30] as Range[]).map((r) => (
            <button
              key={r}
              role="radio"
              aria-checked={range === r}
              onClick={() => setRange(r)}
              className={cn("h-7 rounded-full px-3 text-[12px] font-semibold transition-colors", range === r ? "bg-content text-canvas" : "text-content-3 hover:text-content")}
            >
              {r}D
            </button>
          ))}
        </div>
      </div>

      <div className="mt-5 px-5 pb-4">
        <div className="relative">
        {h && (
          <div className="pointer-events-none absolute -top-2 z-10 -translate-x-1/2 rounded-xl bg-content px-3 py-2 text-canvas" style={{ left: `${((hover! + 0.5) / range) * 100}%` }}>
            <p className="text-[11px] font-semibold opacity-70">{h.date.toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short" })}</p>
            <p className="text-[13px] font-bold">
              {h.minutes ? durationWords(Math.round(h.minutes * 60)) : "No meetings"}
              {h.count ? <span className="font-medium opacity-70"> · {h.count}</span> : null}
            </p>
          </div>
        )}
        <svg ref={svg} viewBox={`0 0 ${W} ${H + 22}`} className="h-[200px] w-full overflow-visible" preserveAspectRatio="none" onMouseLeave={() => setHover(null)}>
          {[0.25, 0.5, 0.75, 1].map((f) => (
            <line key={f} x1={0} x2={W} y1={H - H * f} y2={H - H * f} stroke="rgb(var(--sy-hairline))" strokeDasharray="3 5" vectorEffect="non-scaling-stroke" />
          ))}
          {days.map((d, i) => {
            const bh = d.minutes ? Math.max(6, (d.minutes / max) * (H - 8)) : 3;
            const x = i * (bw + gap);
            const today = i === range - 1;
            return (
              <g key={i} onMouseEnter={() => setHover(i)}>
                <rect x={x} y={0} width={bw} height={H} fill="transparent" />
                <rect
                  data-bar
                  x={x}
                  y={H - bh}
                  width={bw}
                  height={bh}
                  rx={Math.min(8, bw / 2)}
                  className="transition-[fill] duration-200"
                  fill={
                    hover === i
                      ? "rgb(var(--sy-signal))"
                      : today
                        ? "rgb(var(--sy-brand))"
                        : d.minutes
                          ? "rgb(var(--sy-brand) / 0.3)"
                          : "rgb(var(--sy-content) / 0.07)"
                  }
                />
                {(range <= 14 || i % 5 === 0 || today) && (
                  <text x={x + bw / 2} y={H + 17} textAnchor="middle" className="fill-content-3 text-[11px] font-semibold" style={{ fontSize: 11 }}>
                    {range === 7 ? d.date.toLocaleDateString(undefined, { weekday: "short" }) : d.date.getDate()}
                  </text>
                )}
              </g>
            );
          })}
        </svg>
        </div>
      </div>
    </div>
  );
}
