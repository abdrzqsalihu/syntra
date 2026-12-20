"use client";

import { applyTheme, type ThemeChoice } from "@/components/shell/theme";

/**
 * The app's theme switch, after the landing page's: the new theme spreads
 * across the screen from the control that was pressed, with a feathered
 * edge, instead of every surface snapping at once. In the dashboard that's
 * the top bar's sun/moon (upper right, where the site's sun sits), the menu
 * item, or the settings option -- the light comes from where you asked for it.
 *
 * Uses the same view-transition rules as the site (html[data-vt="sweep"] in
 * globals.css); nothing about the site changes. Reduced motion, or browsers
 * without view transitions, switch instantly.
 */
export function sweepTheme(choice: ThemeChoice, from?: Element | null) {
  const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const doc = document as Document & { startViewTransition?: (cb: () => void) => { finished: Promise<void> } };
  if (!doc.startViewTransition || reduce) return applyTheme(choice);

  const root = document.documentElement;
  const r = from?.getBoundingClientRect();
  const x = r && r.width ? r.left + r.width / 2 : window.innerWidth - 40;
  const y = r && r.height ? r.top + r.height / 2 : 40;
  root.style.setProperty("--vt-x", `${Math.round(x)}px`);
  root.style.setProperty("--vt-y", `${Math.round(y)}px`);
  root.dataset.vt = "sweep";
  doc.startViewTransition(() => applyTheme(choice)).finished.finally(() => delete root.dataset.vt);
}
