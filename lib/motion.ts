"use client";

import { useGSAP } from "@gsap/react";
import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { SplitText } from "gsap/SplitText";
import { useRef, type RefObject } from "react";

/**
 * Syntra's motion language. One family of curves and one timing scale for
 * the whole product, so every movement feels like it comes from the same hand:
 *
 *   enter  expo.out    -- things arrive quickly and settle slowly, like paper laid down
 *   move   power3.inOut -- things that travel (markers, panels, the sidebar)
 *   exit   power2.in   -- leaving is brief and never draws attention
 *
 * Durations are short: the interface should feel immediate, with the
 * easing doing the expressive work, not the clock.
 */

if (typeof window !== "undefined") {
  gsap.registerPlugin(useGSAP, ScrollTrigger, SplitText);
  gsap.defaults({ ease: "expo.out", duration: 0.6 });
}

export { gsap, useGSAP, ScrollTrigger, SplitText };

export const ease = {
  enter: "expo.out",
  move: "power3.inOut",
  exit: "power2.in",
  spring: "back.out(1.6)",
} as const;

export const dur = {
  xs: 0.16,
  sm: 0.28,
  md: 0.48,
  lg: 0.8,
  xl: 1.1,
} as const;

export function prefersReducedMotion() {
  return typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/**
 * Orchestrated page entrance. Inside `scope`:
 *  - [data-split] headlines rise line by line out of a mask (SplitText)
 *  - [data-enter] elements follow in document order, staggered
 *  - [data-reveal] elements wait until they scroll into view
 *  - [data-rule] hairlines draw from left to right
 * With reduced motion, everything is simply shown.
 */
// Returns RefObject<T> (not T | null): with @types/react 18 that is what useRef<T>(null) yields and what JSX ref props accept.
export function useEntrance<T extends HTMLElement = HTMLDivElement>(deps: unknown[] = []): RefObject<T> {
  const scope = useRef<T>(null);

  useGSAP(
    () => {
      const root = scope.current;
      if (!root) return;
      const mm = gsap.matchMedia();

      mm.add("(prefers-reduced-motion: no-preference)", () => {
        const tl = gsap.timeline({ defaults: { ease: ease.enter } });

        const heads = gsap.utils.toArray<HTMLElement>("[data-split]", root);
        heads.forEach((el, i) => {
          const split = SplitText.create(el, { type: "lines", mask: "lines", linesClass: "split-line" });
          tl.from(split.lines, { yPercent: 105, duration: dur.xl, stagger: 0.08 }, i === 0 ? 0 : "<0.1");
        });

        const rules = gsap.utils.toArray<HTMLElement>("[data-rule]", root);
        if (rules.length) tl.from(rules, { scaleX: 0, transformOrigin: "0% 50%", duration: dur.xl, ease: ease.move, stagger: 0.06 }, 0.05);

        const items = gsap.utils.toArray<HTMLElement>("[data-enter]", root);
        if (items.length) tl.from(items, { y: 18, autoAlpha: 0, duration: dur.lg, stagger: 0.045, clearProps: "transform" }, heads.length ? 0.18 : 0);

        const reveals = gsap.utils.toArray<HTMLElement>("[data-reveal]", root);
        if (reveals.length) {
          gsap.set(reveals, { y: 24, autoAlpha: 0 });
          ScrollTrigger.batch(reveals, {
            start: "top 92%",
            once: true,
            onEnter: (batch) => gsap.to(batch, { y: 0, autoAlpha: 1, duration: dur.lg, stagger: 0.06, ease: ease.enter, clearProps: "transform" }),
          });
        }
      });

      return () => mm.revert();
    },
    { scope, dependencies: deps }
  );

  return scope;
}

/** Animate a list's newly-added rows in, and nothing else -- used for notes, tasks, chat. */
export function enterRow(el: Element | null) {
  if (!el || prefersReducedMotion()) return;
  gsap.fromTo(
    el,
    { autoAlpha: 0, y: 10, backgroundColor: "rgb(var(--sy-signal) / 0.08)" },
    { autoAlpha: 1, y: 0, duration: dur.md, ease: ease.enter, clearProps: "transform" }
  );
  gsap.to(el, { backgroundColor: "rgb(var(--sy-signal) / 0)", duration: 1.6, delay: 0.4, ease: "none", clearProps: "backgroundColor" });
}

/** Collapse a row out of a list before it is removed from state. */
export function exitRow(el: Element | null, onComplete: () => void) {
  if (!el || prefersReducedMotion()) return onComplete();
  gsap.to(el, {
    autoAlpha: 0,
    height: 0,
    paddingTop: 0,
    paddingBottom: 0,
    marginTop: 0,
    marginBottom: 0,
    duration: dur.sm,
    ease: ease.exit,
    onComplete,
  });
}

/** A small, physical "ok" -- used on copy, save and toggle feedback. */
export function pulse(el: Element | null) {
  if (!el || prefersReducedMotion()) return;
  gsap.fromTo(el, { scale: 0.94 }, { scale: 1, duration: dur.md, ease: ease.spring });
}

/** Roll text in a fixed-height box: old value leaves upward, new one arrives from below. */
export function rollText(el: HTMLElement | null, next: string) {
  if (!el) return;
  if (prefersReducedMotion() || el.textContent === next) {
    el.textContent = next;
    return;
  }
  gsap
    .timeline()
    .to(el, { yPercent: -100, autoAlpha: 0, duration: dur.xs, ease: ease.exit })
    .add(() => {
      el.textContent = next;
    })
    .fromTo(el, { yPercent: 100, autoAlpha: 0 }, { yPercent: 0, autoAlpha: 1, duration: dur.md, ease: ease.enter });
}
