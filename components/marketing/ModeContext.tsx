"use client";

import { CalendarClock, NotebookPen, Video } from "lucide-react";
import { motion, useReducedMotion } from "motion/react";
import { createContext, useCallback, useContext, useRef, useState, type ReactNode } from "react";

import { cn } from "@/lib/utils";

import { DUR, EASE } from "./motion";

/**
 * One meeting's life in three steps. A single piece of state ties together
 * the hero's switcher, the docked rail and the
 * lifecycle stage, so choosing a step anywhere answers everywhere -- and the
 * switcher itself travels from the hero into the rail as one element.
 */

export type StepId = "schedule" | "meet" | "keep";

export const STEPS: { id: StepId; label: string; short: string; icon: typeof Video }[] = [
  { id: "schedule", label: "Schedule", short: "Schedule", icon: CalendarClock },
  { id: "meet", label: "Meet", short: "Meet", icon: Video },
  { id: "keep", label: "Follow up", short: "Follow up", icon: NotebookPen },
];

type Ctx = {
  step: StepId | null;
  setStep: (s: StepId | null) => void;
  /** Is the switcher docked in the lifecycle rail (rather than sitting in the hero)? */
  docked: boolean;
  setDocked: (d: boolean) => void;
  /** Scroll the lifecycle to a step. Registered by the lifecycle itself. */
  go: (s: StepId) => void;
  register: (fn: (s: StepId) => void) => void;
};

const StepContext = createContext<Ctx | null>(null);

export function StepProvider({ children }: { children: ReactNode }) {
  const [step, setStep] = useState<StepId | null>(null);
  const [docked, setDocked] = useState(false);
  const goRef = useRef<(s: StepId) => void>(() => {});
  const go = useCallback((s: StepId) => goRef.current(s), []);
  const register = useCallback((fn: (s: StepId) => void) => {
    goRef.current = fn;
  }, []);
  return <StepContext.Provider value={{ step, setStep, docked, setDocked, go, register }}>{children}</StepContext.Provider>;
}

export function useStep() {
  const c = useContext(StepContext);
  if (!c) throw new Error("useStep outside StepProvider");
  return c;
}

/**
 * The segmented step control. The whole control carries a layoutId, so when
 * the hero's copy unmounts and the rail's mounts it flies between the two
 * positions; inside it, the active pill slides between options.
 */
export function StepSwitcher({ where, className }: { where: "hero" | "rail"; className?: string }) {
  const { step, go } = useStep();
  const reduce = useReducedMotion();
  const t = { duration: reduce ? 0 : DUR.pill, ease: EASE.inOut };

  return (
    <motion.div
      layoutId={reduce ? undefined : "step-switcher"}
      transition={{ duration: reduce ? 0 : 0.6, ease: EASE.inOut }}
      role="tablist"
      aria-label="A meeting, step by step"
      className={cn(
        "flex w-fit items-center gap-0.5 rounded-full border border-[rgb(var(--mk-line)/0.1)] bg-[rgb(var(--mk-card)/0.78)] p-1 backdrop-blur-md",
        where === "rail" && "bg-[rgb(var(--mk-card)/0.9)]",
        className
      )}
      style={{ borderRadius: 999 }}
    >
      {STEPS.map((s, i) => {
        const on = step === s.id;
        return (
          <button
            key={s.id}
            type="button"
            role="tab"
            aria-selected={on}
            onClick={() => go(s.id)}
            className={cn(
              "relative flex h-8 items-center gap-1.5 whitespace-nowrap rounded-full px-3 text-[13px] font-medium transition-[color,transform] duration-300 active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/60 sm:px-3.5",
              on ? "text-content" : "text-content/55 hover:text-content"
            )}
          >
            {on && (
              <motion.span
                layoutId={`step-pill-${where}`}
                className="absolute inset-0 rounded-full bg-[rgb(var(--mk-card))] ring-1 ring-[rgb(var(--mk-line)/0.1)]"
                style={{ borderRadius: 999 }}
                transition={t}
              />
            )}
            <span className={cn("mk-meta relative text-[10.5px] transition-colors", on ? "text-content-2" : "text-content/40")}>{String(i + 1).padStart(2, "0")}</span>
            <s.icon className={cn("relative hidden h-3.5 w-3.5 transition-colors sm:block", on && "text-brand")} aria-hidden />
            <span className="relative sm:hidden">{s.short}</span>
            <span className="relative hidden sm:inline">{s.label}</span>
          </button>
        );
      })}
    </motion.div>
  );
}
