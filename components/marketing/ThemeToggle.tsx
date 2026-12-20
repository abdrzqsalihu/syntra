"use client";

import { Monitor, Moon, Sun } from "lucide-react";
import { useEffect, useState } from "react";

import { useTheme, type ThemeChoice } from "@/components/shell/theme";
import { cn } from "@/lib/utils";

/**
 * Theme controls for the site, on the app's own theme system (same storage
 * key and pre-paint script), so the choice carries into the product. Where
 * the browser supports view transitions, the new theme spreads across the
 * page from the hero's sun -- day breaking, or night falling, from where the
 * light comes from -- with a soft edge, sky, clouds and content changing
 * together. When the hero is off screen it spreads from the control that
 * was pressed. Reduced motion, or no support, switches instantly.
 */

function transition(apply: () => void, from?: HTMLElement | null) {
  const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const doc = document as Document & { startViewTransition?: (cb: () => void) => { finished: Promise<void> } };
  if (!doc.startViewTransition || reduce) return apply();

  const root = document.documentElement;
  const sun = document.querySelector<HTMLElement>(".mk-sun")?.getBoundingClientRect();
  const sunInView = sun && sun.bottom > 0 && sun.top < window.innerHeight;
  const at = sunInView ? sun : from?.getBoundingClientRect();
  const x = at ? at.left + at.width / 2 : window.innerWidth;
  const y = at ? at.top + at.height / 2 : 0;
  root.style.setProperty("--vt-x", `${Math.round(x)}px`);
  root.style.setProperty("--vt-y", `${Math.round(y)}px`);
  root.dataset.vt = "sweep";
  doc.startViewTransition(apply).finished.finally(() => delete root.dataset.vt);
}

function useSystemLight() {
  const [light, setLight] = useState(false);
  useEffect(() => {
    const q = window.matchMedia("(prefers-color-scheme: light)");
    const on = () => setLight(q.matches);
    on();
    q.addEventListener("change", on);
    return () => q.removeEventListener("change", on);
  }, []);
  return light;
}

/** The navigation's one-tap switch between light and dark. */
export default function ThemeToggle({ className }: { className?: string }) {
  const [choice, setTheme] = useTheme();
  const systemLight = useSystemLight();
  const light = choice === "light" || (choice === "system" && systemLight);

  return (
    <button
      type="button"
      onClick={(e) => transition(() => setTheme(light ? "dark" : "light"), e.currentTarget)}
      aria-label={light ? "Switch to dark theme" : "Switch to light theme"}
      className={cn(
        "relative grid h-9 w-9 place-items-center rounded-full text-content-2 ring-1 ring-inset ring-hairline transition-colors hover:text-content hover:ring-hairline-strong focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-signal/60",
        className
      )}
    >
      <Sun className={cn("absolute h-[17px] w-[17px] transition-[opacity,transform] duration-300 ease-enter", light ? "rotate-0 scale-100 opacity-100" : "-rotate-90 scale-50 opacity-0")} aria-hidden />
      <Moon className={cn("absolute h-[17px] w-[17px] transition-[opacity,transform] duration-300 ease-enter", light ? "rotate-90 scale-50 opacity-0" : "rotate-0 scale-100 opacity-100")} aria-hidden />
    </button>
  );
}

const OPTIONS: { id: ThemeChoice; label: string; icon: typeof Sun }[] = [
  { id: "light", label: "Light", icon: Sun },
  { id: "dark", label: "Dark", icon: Moon },
  { id: "system", label: "System", icon: Monitor },
];

/** Light / Dark / System, the same three choices the app's Appearance menu offers. */
export function ThemeSegment({ className }: { className?: string }) {
  const [choice, setTheme] = useTheme();
  const index = OPTIONS.findIndex((o) => o.id === choice);

  return (
    <div role="radiogroup" aria-label="Theme" className={cn("relative inline-flex rounded-full bg-[rgb(var(--mk-line)/0.05)] p-1 ring-1 ring-inset ring-[rgb(var(--mk-line)/0.08)]", className)}>
      <span
        aria-hidden
        className="absolute bottom-1 top-1 w-[calc((100%-8px)/3)] rounded-full bg-[rgb(var(--mk-card))] ring-1 ring-[rgb(var(--mk-line)/0.1)] transition-transform duration-500"
        style={{ left: 4, transform: `translateX(${Math.max(0, index) * 100}%)`, transitionTimingFunction: "cubic-bezier(0.77,0,0.175,1)" }}
      />
      {OPTIONS.map((o) => {
        const on = choice === o.id;
        return (
          <button
            key={o.id}
            type="button"
            role="radio"
            aria-checked={on}
            onClick={(e) => transition(() => setTheme(o.id), e.currentTarget)}
            className={cn(
              "relative z-10 flex h-8 w-[84px] items-center justify-center gap-1.5 rounded-full text-[12.5px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/60",
              on ? "text-content" : "text-content-3 hover:text-content-2"
            )}
          >
            <o.icon className="h-3.5 w-3.5" aria-hidden />
            {o.label}
          </button>
        );
      })}
    </div>
  );
}
