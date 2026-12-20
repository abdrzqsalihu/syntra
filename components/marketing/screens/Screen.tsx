"use client";

import { useLayoutEffect, useRef, useState, type ReactNode } from "react";

import { cn } from "@/lib/utils";

/**
 * Renders a product screen at its real design width and scales it to fit,
 * so previews keep the app's true proportions instead of being redrawn as
 * miniatures. Below `compactBelow` the screen is asked for its compact
 * layout at native size -- the same choice the app makes on a phone.
 *
 * Compact layouts are drawn a little larger than the phone and scaled down
 * by `compactScale`, so a preview's labels sit a step below the page's own
 * type instead of matching it.
 *
 * `fill` makes the screen take the height of its container (at the scaled
 * size), so full-height screens like the room fill a window the way they
 * fill a browser, instead of leaving an empty band underneath.
 *
 * Scaling uses a transform, so screens rendered here avoid layout
 * animations (whose measurements would be scaled twice).
 */
export default function Screen({
  design,
  compactBelow = 640,
  compactScale = 0.86,
  fill = false,
  className,
  children,
}: {
  design: number;
  compactBelow?: number;
  compactScale?: number;
  fill?: boolean;
  className?: string;
  children: (compact: boolean) => ReactNode;
}) {
  const outer = useRef<HTMLDivElement>(null);
  const inner = useRef<HTMLDivElement>(null);
  const [box, setBox] = useState<{ w: number; h: number } | null>(null);
  const [contentH, setContentH] = useState(0);

  useLayoutEffect(() => {
    const o = outer.current;
    const i = inner.current;
    if (!o || !i) return;
    const ro = new ResizeObserver(() => {
      setBox({ w: o.clientWidth, h: o.clientHeight });
      setContentH(i.offsetHeight);
    });
    ro.observe(o);
    ro.observe(i);
    return () => ro.disconnect();
  }, []);

  const w = box?.w ?? null;
  const compact = w !== null && w < compactBelow;
  const scale = w === null ? 1 : compact ? compactScale : Math.min(1, w / design);
  const width = w === null ? design : compact ? w / compactScale : Math.max(w, design);
  const height = fill && box ? box.h / scale : undefined;

  return (
    <div
      ref={outer}
      className={cn("relative overflow-hidden", fill && "h-full", className)}
      style={{ height: fill || w === null ? undefined : contentH * scale }}
    >
      <div
        ref={inner}
        style={{
          width,
          height,
          transform: scale === 1 ? undefined : `scale(${scale})`,
          transformOrigin: "top left",
          visibility: w === null ? "hidden" : undefined,
        }}
      >
        {children(compact)}
      </div>
    </div>
  );
}
