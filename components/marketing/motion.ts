/**
 * The site's motion vocabulary. Every animation on the marketing pages draws
 * its easing and timing from here, so navigation, content and product demos
 * move like parts of one system rather than a collection of effects.
 *
 *   out     things arriving or settling (entrances, swaps)       -- fast start, long soft landing
 *   inOut   things moving across the screen (pills, the stage)   -- symmetric
 *   drawer  sheets and panels sliding in                          -- iOS-like
 *
 * Durations by role: press feedback is near-instant, state swaps inside a
 * product are quick, entrances take their time, scenes take longest.
 */

export const EASE = {
  out: [0.16, 1, 0.3, 1] as const,
  inOut: [0.77, 0, 0.175, 1] as const,
  drawer: [0.32, 0.72, 0, 1] as const,
};

export const DUR = {
  press: 0.14,
  swap: 0.32,
  pill: 0.45,
  enter: 0.75,
  scene: 0.9,
};

/** The nav's morph and anything that should feel physically continuous with scrolling. */
export const SPRING_NAV = { stiffness: 220, damping: 32, mass: 0.7 };

/** Height of the floating navigation plus breathing room: section jumps land below it. */
export const NAV_OFFSET = 92;

/** Scroll to an element so it lands just below the floating navigation. */
export function scrollToId(id: string, extra = 0) {
  const el = document.getElementById(id);
  if (!el) return;
  const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const top = el.getBoundingClientRect().top + window.scrollY - NAV_OFFSET + extra;
  window.scrollTo({ top, behavior: reduce ? "auto" : "smooth" });
}
