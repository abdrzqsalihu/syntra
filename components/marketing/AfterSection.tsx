"use client";

import { CalendarClock, Clapperboard, Gavel, ListTodo } from "lucide-react";
import { useState } from "react";

import { cn } from "@/lib/utils";

import { SectionHead } from "./Chrome";
import Reveal from "./Reveal";
import DashboardScreen, { type DashSpot } from "./screens/Dashboard";
import Screen from "./screens/Screen";

const ITEMS: { id: Exclude<DashSpot, null>; icon: typeof Gavel; title: string; body: string }[] = [
  { id: "tasks", icon: ListTodo, title: "Your tasks", body: "What's been assigned to you, and when it's due." },
  { id: "next", icon: CalendarClock, title: "What's next", body: "Your next meeting, with a countdown and a quick way in." },
  { id: "decisions", icon: Gavel, title: "Decisions", body: "What your meetings agreed, in the words it was written down." },
  { id: "recordings", icon: Clapperboard, title: "Recordings", body: "Go back to a call when you need to." },
];

/**
 * After the call, the meeting doesn't stay on its own page. The real
 * dashboard, the afternoon after the design review, set into the page
 * rather than framed as a screenshot: a hairline edge, and a fade where it
 * runs out. Pick one of the things the meeting left behind and the panel it
 * lives in lights up while the rest of the page steps back.
 */
export default function AfterSection() {
  const [spot, setSpot] = useState<Exclude<DashSpot, null>>("tasks");

  return (
    <section id="after" className="scroll-mt-24 px-5 pb-20 pt-24 lg:pb-28 lg:pt-32">
      <div className="mx-auto max-w-[1320px] 2xl:max-w-[1440px]">
        <Reveal>
          <SectionHead statement="Pick up where the meeting left off." continuation="Your dashboard shows what you need to do, what's coming up and what was decided." />
        </Reveal>

        <Reveal delay={0.06} className="mt-10 lg:mt-12">
          <div role="radiogroup" aria-label="Follow what the meeting left" className="grid grid-cols-2 border-y border-[rgb(var(--mk-line)/0.1)] lg:grid-cols-4">
            {ITEMS.map((it, i) => {
              const on = spot === it.id;
              return (
                <button
                  key={it.id}
                  type="button"
                  role="radio"
                  aria-checked={on}
                  onClick={() => setSpot(it.id)}
                  className={cn(
                    "group relative flex flex-col items-start gap-2 px-4 py-5 text-left transition-colors duration-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand/60 sm:px-6 sm:py-6",
                    i % 2 === 1 && "border-l border-[rgb(var(--mk-line)/0.1)]",
                    i === 2 && "lg:border-l",
                    i > 1 && "border-t border-[rgb(var(--mk-line)/0.1)] lg:border-t-0",
                    on ? "bg-[rgb(var(--mk-line)/0.035)]" : "hover:bg-[rgb(var(--mk-line)/0.02)]"
                  )}
                >
                  <span aria-hidden className={cn("absolute inset-x-0 top-[-1px] h-[2px] origin-left bg-brand transition-transform duration-500", on ? "scale-x-100" : "scale-x-0")} style={{ transitionTimingFunction: "cubic-bezier(0.16,1,0.3,1)" }} />
                  <span className="flex items-center gap-2.5">
                    <it.icon className={cn("h-[18px] w-[18px] transition-colors duration-300", on ? "text-brand" : "text-content-3 group-hover:text-content-2")} aria-hidden />
                    <span className={cn("text-[15px] font-medium transition-colors", on ? "text-content" : "text-content-2 group-hover:text-content")}>{it.title}</span>
                  </span>
                  <span className="hidden text-[13.5px] leading-[1.5] text-content-3 sm:block">{it.body}</span>
                </button>
              );
            })}
          </div>
        </Reveal>

        {/* the dashboard, set into the page: a hairline top edge, and a fade where it runs out */}
        <Reveal delay={0.1} className="mt-10 lg:mt-12">
          <div
            className="overflow-hidden rounded-t-[16px] border border-b-0 border-[rgb(var(--mk-line)/0.1)] bg-canvas"
            style={{ maskImage: "linear-gradient(to bottom, #000 88%, transparent 100%)", WebkitMaskImage: "linear-gradient(to bottom, #000 88%, transparent 100%)" }}
          >
            <Screen design={1400} compactBelow={720} compactScale={1}>
              {(c) => <DashboardScreen compact={c} spot={spot} />}
            </Screen>
          </div>
        </Reveal>
      </div>
    </section>
  );
}
