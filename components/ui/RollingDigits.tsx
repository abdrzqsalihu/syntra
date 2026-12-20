"use client";

import { useLayoutEffect, useRef } from "react";

import { dur, ease, gsap, prefersReducedMotion } from "@/lib/motion";
import { cn } from "@/lib/utils";

/**
 * A clock face whose characters roll individually when they change, like
 * a departure board set in type. Only the digits that moved animate.
 */
export default function RollingDigits({ value, className }: { value: string; className?: string }) {
  const cells = useRef<(HTMLSpanElement | null)[]>([]);
  const prev = useRef<string>(value);

  useLayoutEffect(() => {
    const before = prev.current;
    prev.current = value;
    if (before === value || prefersReducedMotion()) return;
    for (let i = 0; i < value.length; i++) {
      if (before[i] === value[i]) continue;
      const el = cells.current[i];
      if (!el) continue;
      gsap.fromTo(el, { yPercent: 70, autoAlpha: 0 }, { yPercent: 0, autoAlpha: 1, duration: dur.md, ease: ease.enter });
    }
  }, [value]);

  return (
    <span className={cn("inline-flex font-mono tabular-nums", className)} aria-label={value} role="timer">
      {value.split("").map((c, i) => (
        <span key={i} className="inline-block overflow-hidden" aria-hidden>
          <span ref={(el) => void (cells.current[i] = el)} className={cn("inline-block", c === ":" && "opacity-40")}>
            {c}
          </span>
        </span>
      ))}
    </span>
  );
}
