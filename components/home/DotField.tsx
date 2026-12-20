"use client";

import { useEffect, useRef } from "react";

/**
 * The featured panel's dot grid, drawn so it can move: the same 16px grid as
 * the printed `.tone-signal` texture, but the dots near the pointer ease
 * away from it -- a soft dent in the surface that follows the cursor -- and
 * settle back once it leaves. Only the dots within reach move; the canvas
 * only animates while something is moving.
 *
 * Colour comes from `--dot` (globals.css): a faint ink at night, Soft Violet
 * by day so the pattern still reads on white. Touch, coarse pointers and
 * reduced motion get the still pattern.
 */

const GAP = 16;
const R = 1; // dot radius, as the CSS texture
const REACH = 110; // px around the pointer that feel it
const PUSH = 14; // the most a dot moves

export default function DotField() {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = ref.current;
    const host = canvas?.parentElement;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !host || !ctx) return;

    const live = window.matchMedia("(hover: hover) and (pointer: fine)").matches && !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let w = 0;
    let h = 0;
    let dots: { x: number; y: number; dx: number; dy: number }[] = [];
    let color = "";
    const p = { x: -1e4, y: -1e4, on: false };
    let raf = 0;

    const layout = () => {
      const r = host.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      w = r.width;
      h = r.height;
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      dots = [];
      for (let y = GAP / 2; y < h; y += GAP) for (let x = GAP / 2; x < w; x += GAP) dots.push({ x, y, dx: 0, dy: 0 });
      color = getComputedStyle(canvas).getPropertyValue("--dot").trim() || "rgba(128,128,128,0.08)";
    };

    const draw = () => {
      ctx.clearRect(0, 0, w, h);
      ctx.fillStyle = color;
      ctx.beginPath();
      for (const d of dots) {
        ctx.moveTo(d.x + d.dx + R, d.y + d.dy);
        ctx.arc(d.x + d.dx, d.y + d.dy, R, 0, Math.PI * 2);
      }
      ctx.fill();
    };

    const tick = () => {
      raf = 0;
      let moving = false;
      for (const d of dots) {
        let tx = 0;
        let ty = 0;
        if (p.on) {
          const ox = d.x - p.x;
          const oy = d.y - p.y;
          const dist = Math.hypot(ox, oy);
          if (dist < REACH && dist > 0.01) {
            const f = (1 - dist / REACH) ** 2 * PUSH; // strongest under the pointer, nothing at the edge
            tx = (ox / dist) * f;
            ty = (oy / dist) * f;
          }
        }
        d.dx += (tx - d.dx) * 0.18;
        d.dy += (ty - d.dy) * 0.18;
        if (Math.abs(tx - d.dx) > 0.02 || Math.abs(ty - d.dy) > 0.02) moving = true;
        else {
          d.dx = tx;
          d.dy = ty;
        }
      }
      draw();
      if (moving) raf = requestAnimationFrame(tick);
    };
    const wake = () => {
      if (!raf) raf = requestAnimationFrame(tick);
    };

    const move = (e: PointerEvent) => {
      if (e.pointerType !== "mouse") return;
      const r = host.getBoundingClientRect();
      p.x = e.clientX - r.left;
      p.y = e.clientY - r.top;
      p.on = true;
      wake();
    };
    const leave = () => {
      p.on = false;
      wake();
    };

    layout();
    draw();
    const ro = new ResizeObserver(() => (layout(), draw()));
    ro.observe(host);
    // the theme changes the dot colour
    const mo = new MutationObserver(() => (layout(), draw()));
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
    if (live) {
      host.addEventListener("pointermove", move);
      host.addEventListener("pointerleave", leave);
    }
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      mo.disconnect();
      host.removeEventListener("pointermove", move);
      host.removeEventListener("pointerleave", leave);
    };
  }, []);

  return <canvas ref={ref} aria-hidden className="dot-field pointer-events-none absolute inset-0 -z-10 h-full w-full" />;
}
