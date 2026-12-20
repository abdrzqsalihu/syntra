"use client";

import { useEffect, useRef } from "react";

/**
 * Adapted from React Bits' VariableProximity, in Manrope's own weight axis.
 * The hero sets the meeting light and what it leaves heavy; near the
 * pointer, the light line takes on weight, letter by letter, and lets it go
 * as the pointer leaves. Heavier glyphs are wider, so each letter's measured
 * growth is cancelled with a negative margin -- the line never shifts.
 *
 * Mouse and fine pointers only; static for touch and reduced motion. The
 * text stays one readable string for assistive tech.
 */
export default function ProximityWeight({
  text,
  from = 300,
  to = 560,
  radius = 170,
  className,
}: {
  text: string;
  from?: number;
  to?: number;
  radius?: number;
  className?: string;
}) {
  const root = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    const el = root.current;
    if (!el) return;
    if (!window.matchMedia("(hover: hover) and (pointer: fine)").matches) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

    const letters = Array.from(el.querySelectorAll<HTMLSpanElement>("[data-l]"));
    const level = letters.map(() => 0);
    const goal = letters.map(() => 0);
    let grow: number[] = letters.map(() => 0);
    const pointer = { x: 0, y: 0, on: false };
    let raf = 0;
    let last = 0;

    const weight = (t: number) => `'wght' ${(from + (to - from) * t).toFixed(1)}`;

    // How much wider each letter is at full weight.
    const measure = () => {
      grow = letters.map((l) => {
        l.style.marginRight = "";
        l.style.fontVariationSettings = weight(1);
        const wide = l.getBoundingClientRect().width;
        l.style.fontVariationSettings = weight(0);
        return wide - l.getBoundingClientRect().width;
      });
      letters.forEach((l, i) => {
        l.style.fontVariationSettings = weight(level[i]);
        l.style.marginRight = level[i] ? `${(-grow[i] * level[i]).toFixed(2)}px` : "";
      });
    };

    const tick = (now: number) => {
      raf = 0;
      const dt = last ? Math.min(64, now - last) : 16;
      last = now;
      letters.forEach((l, i) => {
        if (!pointer.on) return void (goal[i] = 0);
        const r = l.getBoundingClientRect();
        const d = Math.hypot(pointer.x - (r.left + r.width / 2), pointer.y - (r.top + r.height / 2));
        goal[i] = d >= radius ? 0 : (Math.exp(-2 * (d / radius) ** 2) - Math.exp(-2)) / (1 - Math.exp(-2));
      });
      const ease = 1 - Math.exp(-dt / 110);
      let moving = false;
      letters.forEach((l, i) => {
        let next = level[i] + (goal[i] - level[i]) * ease;
        if (Math.abs(goal[i] - next) < 0.003) next = goal[i];
        else moving = true;
        if (next === level[i]) return;
        level[i] = next;
        l.style.fontVariationSettings = weight(next);
        l.style.marginRight = next ? `${(-grow[i] * next).toFixed(2)}px` : "";
      });
      if (moving) raf = requestAnimationFrame(tick);
      else last = 0;
    };
    const wake = () => {
      if (!raf) raf = requestAnimationFrame(tick);
    };

    const move = (e: PointerEvent) => {
      if (e.pointerType !== "mouse") return;
      pointer.x = e.clientX;
      pointer.y = e.clientY;
      pointer.on = true;
      wake();
    };
    const leave = () => {
      pointer.on = false;
      wake();
    };

    measure();
    document.fonts?.ready.then(measure);
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    window.addEventListener("pointermove", move, { passive: true });
    window.addEventListener("scroll", wake, { passive: true });
    document.documentElement.addEventListener("pointerleave", leave);
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      window.removeEventListener("pointermove", move);
      window.removeEventListener("scroll", wake);
      document.documentElement.removeEventListener("pointerleave", leave);
    };
  }, [text, from, to, radius]);

  const words = text.split(" ");
  return (
    <span ref={root} className={className}>
      <span aria-hidden>
        {words.map((w, wi) => (
          <span key={wi} className="inline-block whitespace-nowrap">
            {w.split("").map((ch, ci) => (
              <span key={ci} data-l="" className="inline-block">
                {ch}
              </span>
            ))}
            {wi < words.length - 1 && <span className="inline-block">&nbsp;</span>}
          </span>
        ))}
      </span>
      <span className="sr-only">{text}</span>
    </span>
  );
}
