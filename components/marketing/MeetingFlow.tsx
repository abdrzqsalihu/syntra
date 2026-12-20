"use client";

import { CalendarClock, Gavel, LayoutGrid, ListTodo, UserPlus, Video } from "lucide-react";
import { AnimatePresence, motion, useMotionValueEvent, useReducedMotion, useScroll, useTransform } from "motion/react";
import { useEffect, useRef, useState } from "react";

import { cn } from "@/lib/utils";

import { DECISIONS, MEETING, TASKS } from "./screens/demo";

/**
 * The close, as a route through the three stages: scheduled and invited,
 * the call itself, then the decisions and tasks that come out of it, ending
 * in the workspace where the work carries on.
 * The line draws itself as the section scrolls in (scroll-linked, after
 * React Bits' ScrollReveal and AnimatedContent, without their GSAP), each
 * station lights as the line reaches it, and a small pulse keeps travelling
 * the route afterwards. Point at a station to see what this meeting left
 * there. Still and complete for reduced motion.
 */

const STATIONS = [
  { icon: CalendarClock, label: "Scheduled", meta: MEETING.day, detail: `${MEETING.title}, ${MEETING.day} at ${MEETING.start}, on one link` },
  { icon: UserPlus, label: "Invited", meta: "3 people", detail: "Daniel, Priya and Sam get the link and a reminder" },
  { icon: Video, label: "The call", meta: "4 joined", detail: "Chat, screen sharing and notes, recorded when it's useful" },
  { icon: Gavel, label: "Decisions", meta: `${DECISIONS.length} made`, detail: `“${DECISIONS[0].body}”` },
  { icon: ListTodo, label: "Tasks", meta: `${TASKS.length} assigned`, detail: `${TASKS[0].title} · ${TASKS[0].who} · ${TASKS[0].due}` },
  { icon: LayoutGrid, label: "Workspace", meta: MEETING.workspace, detail: "Next up there: Onboarding launch check, Tue 22 Dec" },
];

export default function MeetingFlow() {
  const reduce = useReducedMotion();
  const ref = useRef<HTMLDivElement>(null);
  const { scrollYProgress } = useScroll({ target: ref, offset: ["start 92%", "start 45%"] });
  const draw = useTransform(scrollYProgress, [0, 1], [0, 1]);
  const [reached, setReached] = useState(reduce ? STATIONS.length : 0);
  const [hover, setHover] = useState<number | null>(null);

  const sync = (v: number) => !reduce && setReached(Math.min(STATIONS.length, Math.floor(v * STATIONS.length + 0.35)));
  useMotionValueEvent(scrollYProgress, "change", sync);
  // Arriving already scrolled (a reload, a jump link) fires no change; read where we are.
  useEffect(() => {
    const id = requestAnimationFrame(() => sync(scrollYProgress.get()));
    return () => cancelAnimationFrame(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const complete = reached >= STATIONS.length;
  const shown = hover;

  return (
    <div ref={ref} className="relative mx-auto w-full max-w-[1040px]">
      {/* the route, through the station marks (wide screens) */}
      <div aria-hidden className="pointer-events-none absolute inset-x-[8.33%] top-[18px] hidden h-px sm:block">
        <span className="absolute inset-0 bg-[rgb(var(--mk-line)/0.1)]" />
        <motion.span className="absolute inset-0 origin-left bg-brand/70" style={{ scaleX: reduce ? 1 : draw }} />
        {complete && !reduce && (
          <motion.span
            className="absolute -top-[2px] h-[5px] w-[5px] -translate-x-1/2 rounded-full bg-brand"
            initial={{ left: "0%", opacity: 0 }}
            animate={{ left: ["0%", "100%"], opacity: [0, 1, 1, 0] }}
            transition={{ duration: 3.2, ease: "easeInOut", repeat: Infinity, repeatDelay: 1.4, times: [0, 0.1, 0.9, 1] }}
          />
        )}
      </div>

      <ol className="relative grid grid-cols-3 gap-x-2 gap-y-6 sm:grid-cols-6" aria-label="What one meeting turns into">
        {STATIONS.map((s, i) => {
          const on = i < reached;
          return (
            <li key={s.label} className="flex flex-col items-center text-center">
              <button
                type="button"
                onMouseEnter={() => setHover(i)}
                onMouseLeave={() => setHover(null)}
                onFocus={() => setHover(i)}
                onBlur={() => setHover(null)}
                aria-describedby="flow-detail"
                className="group flex flex-col items-center rounded-[10px] px-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/60"
              >
                <span
                  className={cn(
                    "grid h-9 w-9 place-items-center rounded-[10px] ring-1 ring-inset transition-[background-color,color,box-shadow,transform] duration-500 [&_svg]:h-[17px] [&_svg]:w-[17px]",
                    on ? "bg-[rgb(var(--mk-card))] text-brand ring-brand/40" : "bg-[rgb(var(--mk-card)/0.5)] text-content-3 ring-[rgb(var(--mk-line)/0.1)]",
                    hover === i && "-translate-y-0.5 ring-brand/70"
                  )}
                  style={{ transitionTimingFunction: "cubic-bezier(0.16,1,0.3,1)" }}
                >
                  <s.icon />
                </span>
                <span className={cn("mt-2.5 text-[13px] font-medium transition-colors duration-500", on ? "text-content" : "text-content-3")}>{s.label}</span>
                <span className={cn("mt-0.5 font-mono text-[11px] transition-opacity duration-500", on ? "text-content-3 opacity-100" : "opacity-0")}>{s.meta}</span>
              </button>
            </li>
          );
        })}
      </ol>

      {/* what this meeting left at the station you point at */}
      <div id="flow-detail" className="mt-5 flex h-5 justify-center" aria-live="polite">
        <AnimatePresence mode="wait" initial={false}>
          {shown !== null && (
            <motion.p
              key={shown}
              initial={reduce ? false : { opacity: 0, y: 4 }}
              animate={{ opacity: 1, y: 0 }}
              exit={reduce ? undefined : { opacity: 0, y: -3 }}
              transition={{ duration: 0.2 }}
              className="max-w-full truncate text-[13px] text-content-2"
            >
              {STATIONS[shown].detail}
            </motion.p>
          )}
        </AnimatePresence>
      </div>
    </div>
  );
}
