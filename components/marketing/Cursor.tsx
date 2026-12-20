"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

/**
 * Syntra's pointer, adapted from React Bits' TargetCursor. Four corner
 * brackets and a dot -- a camera's framing marks, the way the room frames
 * whoever is speaking -- that change with what they're over:
 *
 * - moving: a small reticle around the dot;
 * - over anything you can press: the brackets lock onto it and frame it,
 *   leaning a little toward the pointer, and squeeze when you press;
 * - over text: the brackets close into an I-beam sized to the type, so the
 *   page still reads as selectable (selection itself is untouched);
 * - over a product demo (`data-cursor`): the reticle carries a name label
 *   drawn like the tiles' in the room -- "You" -- and over a control in a
 *   demo the label takes the action colour, naming the control if its name
 *   isn't already on screen;
 * - over something you drag (`data-cursor-drag`): the reticle widens along
 *   the axis you can move, and stretches further while you hold it;
 * - over a field: the custom cursor steps aside for the native caret.
 *
 * Fine pointers only. Keyboard use hides it until the mouse moves again;
 * reduced motion keeps the states but drops the follow springs. One rAF
 * loop, running only while something is moving.
 */

type Spring = { x: number; v: number };
type Mode = "free" | "lock" | "text" | "field" | "drag";

const TARGETS =
  'a[href], button:not(:disabled), [role="button"], [role="radio"], [role="tab"], [role="switch"], summary, select, [data-cursor-target]';
const TEXT = "p, h1, h2, h3, h4, li, blockquote, dd, dt, figcaption, [data-cursor-text]";
const FIELD = 'input, textarea, [contenteditable="true"], [contenteditable=""]';
const ANGLES = [0, 90, 180, 270];

const SIZE = 24; // free reticle, edge to edge
const CORNER = 7;
const PAD = 5; // breathing room around a locked target
const STROKE = 1.5;

/** Semi-implicit Euler in substeps no longer than 1/240 s, so a slow frame can't blow the spring up. */
function step(s: Spring, goal: number, k: number, c: number, dt: number) {
  const n = Math.max(1, Math.ceil(dt * 240));
  const h = dt / n;
  for (let i = 0; i < n; i++) {
    s.v += (k * (goal - s.x) - c * s.v) * h;
    s.x += s.v * h;
  }
}

const clean = (v: string) => v.replace(/\s*\(demo\)\s*$/i, "").replace(/\s+/g, " ").replace(/\s\d+$/, "").trim();

export default function Cursor() {
  const [host, setHost] = useState<HTMLElement | null>(null);
  const root = useRef<HTMLDivElement>(null);
  const corners = useRef<(HTMLSpanElement | null)[]>([]);
  const dot = useRef<HTMLSpanElement>(null);
  const label = useRef<HTMLSpanElement>(null);
  const stem = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    const fine = window.matchMedia("(hover: hover) and (pointer: fine)");
    const sync = () => setHost(fine.matches ? document.body : null);
    sync();
    fine.addEventListener("change", sync);
    return () => fine.removeEventListener("change", sync);
  }, []);

  useEffect(() => {
    const el = root.current;
    if (!host || !el) return;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const html = document.documentElement;

    const p = { x: -100, y: -100, inside: false, seen: false, pressed: false, keyboard: false };
    const cx: Spring = { x: 0, v: 0 };
    const cy: Spring = { x: 0, v: 0 };
    const hw: Spring = { x: SIZE / 2, v: 0 };
    const hh: Spring = { x: SIZE / 2, v: 0 };
    const rad: Spring = { x: 0, v: 0 };
    const arm: Spring = { x: CORNER, v: 0 };
    const lock: Spring = { x: 0, v: 0 };
    const press: Spring = { x: 0, v: 0 };
    const shown: Spring = { x: 0, v: 0 };
    const tag: Spring = { x: 0, v: 0 };
    const beam: Spring = { x: 0, v: 0 };

    let mode: Mode = "free";
    let target: Element | null = null;
    let targetRadius = 0;
    let caret = 18;
    let text = "";
    let action = false;
    let raf = 0;
    let last = 0;
    let lastText = "";
    let lastAction: boolean | null = null;

    const setHidden = (on: boolean) => html.classList.toggle("mk-cursor", on);

    /** Decide what the pointer is over. Precedence: field, control, demo, text. */
    const read = (node: Element | null) => {
      target = null;
      text = "";
      action = false;
      if (!node) return void (mode = "free");
      if (node.closest(FIELD)) return void (mode = "field");
      const region = node.closest<HTMLElement>("[data-cursor]");
      const hit = node.closest<HTMLElement>(TARGETS);
      if (hit) {
        const r = hit.getBoundingClientRect();
        // Very large hit areas (whole rows, panels) are hovered, not framed.
        if (r.width * r.height < 160_000) {
          mode = "lock";
          target = hit;
          targetRadius = parseFloat(getComputedStyle(hit).borderTopLeftRadius) || 0;
          if (region && region.contains(hit)) {
            const named = clean(hit.dataset.cursorLabel ?? hit.getAttribute("aria-label") ?? "");
            const visible = clean(hit.innerText ?? "").toLowerCase();
            const hidden = named.length > 0 && named.length <= 28 && !visible.includes(named.toLowerCase());
            text = hidden ? named : region.dataset.cursor ?? "";
            action = true;
          } else if (hit.dataset.cursorLabel) {
            text = hit.dataset.cursorLabel;
            action = true;
          }
          return;
        }
      }
      if (region?.hasAttribute("data-cursor-drag")) {
        mode = "drag";
        text = region.dataset.cursor ?? "";
        return;
      }
      if (region) {
        mode = "free";
        text = region.dataset.cursor ?? "";
        return;
      }
      const words = node.closest<HTMLElement>(TEXT);
      if (words && !words.closest("[aria-hidden='true']")) {
        mode = "text";
        caret = Math.min(56, Math.max(14, parseFloat(getComputedStyle(words).fontSize) * 1.05));
        return;
      }
      mode = "free";
    };

    const frame = (now: number) => {
      raf = 0;
      const dt = last ? Math.min(0.05, (now - last) / 1000) : 1 / 60;
      last = now;
      if (target && !target.isConnected) read(null);

      const visible = p.inside && !p.keyboard && mode !== "field";
      const rect = mode === "lock" && target ? target.getBoundingClientRect() : null;

      let gx = p.x;
      let gy = p.y;
      let gw = SIZE / 2;
      let gh = SIZE / 2;
      let gr = 1;
      let ga = CORNER;
      if (rect) {
        const mx = rect.left + rect.width / 2;
        const my = rect.top + rect.height / 2;
        gx = mx + (p.x - mx) * 0.08;
        gy = my + (p.y - my) * 0.08;
        gw = rect.width / 2 + PAD;
        gh = rect.height / 2 + PAD;
        gr = Math.min(targetRadius + PAD, CORNER + 2);
        ga = Math.min(CORNER + 2, gw, gh);
      } else if (mode === "text") {
        gw = 0.75;
        gh = caret / 2;
        gr = 0;
        ga = 4;
      } else if (mode === "drag") {
        gw = SIZE / 2 + (p.pressed ? 12 : 7);
        gh = SIZE / 2 - 3;
      } else if (text) {
        gw = gh = SIZE / 2 + 3;
      }

      step(shown, visible ? 1 : 0, 320, 36, dt);
      step(lock, rect ? 1 : 0, 520, 40, dt);
      step(press, p.pressed ? 1 : 0, 900, 42, dt);
      step(tag, visible && text ? 1 : 0, 420, 38, dt);
      step(beam, mode === "text" ? 1 : 0, 520, 44, dt);

      if (![cx.x, cy.x, hw.x, hh.x].every(Number.isFinite)) p.seen = false;
      if (!p.seen || reduce) {
        cx.x = gx;
        cy.x = gy;
        hw.x = gw;
        hh.x = gh;
        rad.x = gr;
        arm.x = ga;
        cx.v = cy.v = hw.v = hh.v = 0;
        p.seen = p.inside;
      } else {
        const k = rect ? 620 : 2600;
        const c = 2 * Math.sqrt(k) * (rect ? 0.9 : 1);
        step(cx, gx, k, c, dt);
        step(cy, gy, k, c, dt);
        step(hw, gw, 620, 44, dt);
        step(hh, gh, 620, 44, dt);
        step(rad, gr, 620, 50, dt);
        step(arm, ga, 620, 50, dt);
      }

      const squeeze = 1 - press.x * 0.12;
      const w = Math.max(0, hw.x) * squeeze;
      const h = Math.max(0, hh.x) * squeeze;
      const pts = [
        [cx.x - w, cy.x - h],
        [cx.x + w, cy.x - h],
        [cx.x + w, cy.x + h],
        [cx.x - w, cy.x + h],
      ];
      const a = Math.max(2, arm.x);
      const r = Math.max(0, Math.min(rad.x, a));
      corners.current.forEach((c, i) => {
        if (!c) return;
        c.style.transform = `translate3d(${pts[i][0].toFixed(2)}px, ${pts[i][1].toFixed(2)}px, 0) rotate(${ANGLES[i]}deg)`;
        c.style.width = c.style.height = `${a.toFixed(2)}px`;
        c.style.borderTopLeftRadius = `${r.toFixed(2)}px`;
      });

      if (dot.current) {
        const s = (1 - lock.x * 0.9) * (1 - press.x * 0.3) * (mode === "text" ? 0 : 1);
        dot.current.style.transform = `translate3d(${p.x}px, ${p.y}px, 0) translate(-50%, -50%) scale(${Math.max(0, s).toFixed(3)})`;
      }

      if (stem.current) {
        stem.current.style.transform = `translate3d(${(cx.x - STROKE / 2).toFixed(2)}px, ${(cy.x - h).toFixed(2)}px, 0)`;
        stem.current.style.height = `${(2 * h).toFixed(2)}px`;
        stem.current.style.opacity = Math.max(0, Math.min(1, beam.x)).toFixed(3);
      }

      if (label.current) {
        if (text && text !== lastText) label.current.textContent = text;
        if (text) lastText = text;
        if (action !== lastAction) {
          label.current.dataset.action = action ? "true" : "false";
          lastAction = action;
        }
        label.current.style.opacity = Math.max(0, Math.min(1, tag.x)).toFixed(3);
        label.current.style.transform = `translate3d(${(cx.x - w).toFixed(2)}px, ${(cy.x + h + 6).toFixed(2)}px, 0) translateY(${((1 - tag.x) * -4).toFixed(2)}px)`;
      }

      el.style.setProperty("--lock", Math.max(0, Math.min(1, lock.x)).toFixed(3));
      el.style.opacity = Math.max(0, Math.min(1, shown.x)).toFixed(3);

      const settling =
        Math.abs(cx.v) + Math.abs(cy.v) + Math.abs(hw.v) + Math.abs(hh.v) > 0.02 ||
        Math.abs(gx - cx.x) + Math.abs(gy - cy.x) + Math.abs(gw - hw.x) + Math.abs(gh - hh.x) > 0.1 ||
        Math.abs(lock.v) + Math.abs(press.v) + Math.abs(shown.v) + Math.abs(tag.v) + Math.abs(beam.v) > 0.001 ||
        Math.abs((visible ? 1 : 0) - shown.x) > 0.002;
      if (settling || rect) raf = requestAnimationFrame(frame);
      else last = 0;
    };

    const wake = () => {
      if (!raf) raf = requestAnimationFrame(frame);
    };

    const move = (e: PointerEvent) => {
      if (e.pointerType !== "mouse") return;
      p.x = e.clientX;
      p.y = e.clientY;
      p.keyboard = false;
      if (!p.inside) {
        p.inside = true;
        setHidden(true);
      }
      read(e.target as Element);
      wake();
    };
    const down = (e: PointerEvent) => {
      if (e.pointerType !== "mouse") return;
      p.pressed = true;
      wake();
    };
    const up = () => {
      p.pressed = false;
      wake();
    };
    const leave = () => {
      p.inside = false;
      p.pressed = false;
      p.seen = false;
      setHidden(false);
      wake();
    };
    const key = (e: KeyboardEvent) => {
      if (["Tab", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Enter", " "].includes(e.key) && !p.keyboard) {
        p.keyboard = true;
        wake();
      }
    };
    // Content moves under a still pointer while scrolling; re-read it.
    const scroll = () => {
      if (!p.inside) return;
      read(document.elementFromPoint(p.x, p.y));
      wake();
    };

    window.addEventListener("pointermove", move, { passive: true });
    window.addEventListener("pointerdown", down, { passive: true });
    window.addEventListener("pointerup", up, { passive: true });
    window.addEventListener("keydown", key);
    window.addEventListener("scroll", scroll, { passive: true, capture: true });
    html.addEventListener("pointerleave", leave);
    window.addEventListener("blur", leave);
    return () => {
      cancelAnimationFrame(raf);
      setHidden(false);
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerdown", down);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("keydown", key);
      window.removeEventListener("scroll", scroll, { capture: true });
      html.removeEventListener("pointerleave", leave);
      window.removeEventListener("blur", leave);
    };
  }, [host]);

  if (!host) return null;

  return createPortal(
    <div ref={root} className="mk-cursor-layer pointer-events-none fixed inset-0 z-[2147483000]" style={{ opacity: 0 }} aria-hidden="true">
      {ANGLES.map((a, i) => (
        <span
          key={a}
          ref={(n) => {
            corners.current[i] = n;
          }}
          className="mk-cursor-ink absolute left-0 top-0 box-border origin-top-left border-solid will-change-transform"
          style={{ borderWidth: `${STROKE}px 0 0 ${STROKE}px` }}
        />
      ))}
      <span ref={stem} className="mk-cursor-dot absolute left-0 top-0 w-[1.5px] opacity-0 will-change-transform" />
      <span ref={dot} className="mk-cursor-dot absolute left-0 top-0 h-[5px] w-[5px] rounded-full will-change-transform" />
      <span
        ref={label}
        className="mk-cursor-label absolute left-0 top-0 whitespace-nowrap rounded-[6px] px-1.5 py-[3px] text-[11.5px] font-semibold leading-[14px] tracking-[-0.005em] opacity-0 will-change-[transform,opacity]"
      />
    </div>,
    host
  );
}

/**
 * The touch counterpart, adapted from React Bits' ClickSpark: no cursor to
 * draw, so a tap answers with the cursor's four framing marks opening out
 * from the finger, once. Nothing for reduced motion.
 */
export function TapMarks() {
  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const marks = [
      { x: -4, y: -4, r: 0, tx: -9, ty: -9 },
      { x: 4, y: -4, r: 90, tx: 9, ty: -9 },
      { x: 4, y: 4, r: 180, tx: 9, ty: 9 },
      { x: -4, y: 4, r: 270, tx: -9, ty: 9 },
    ];
    const tap = (e: PointerEvent) => {
      if (e.pointerType !== "touch") return;
      const at = document.createElement("span");
      at.className = "mk-tap";
      at.setAttribute("aria-hidden", "true");
      at.style.left = `${e.clientX}px`;
      at.style.top = `${e.clientY}px`;
      for (const m of marks) {
        const i = document.createElement("i");
        i.style.left = `${m.x}px`;
        i.style.top = `${m.y}px`;
        i.style.transformOrigin = "0 0";
        i.style.transform = `rotate(${m.r}deg)`;
        i.style.setProperty("--tx", `${m.tx}px`);
        i.style.setProperty("--ty", `${m.ty}px`);
        at.appendChild(i);
      }
      document.body.appendChild(at);
      window.setTimeout(() => at.remove(), 550);
    };
    window.addEventListener("pointerdown", tap, { passive: true });
    return () => window.removeEventListener("pointerdown", tap);
  }, []);
  return null;
}
