"use client";

import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import Link from "next/link";
import { usePathname } from "next/navigation";

import { Wordmark } from "@/components/brand/DotMark";
import HeroClouds from "@/components/marketing/HeroClouds";

/**
 * The window beside the form: a framed piece of Syntra's own sky -- the
 * same sun, light and clouds as the site, day or night with the theme -- so
 * signing in feels like stepping through from the landing page rather than
 * into a template. One plain line says what this screen is for, and changes
 * with it. On phones the window becomes a short band above the form.
 */

const COPY = {
  in: { title: "Welcome back.", body: "Your meetings, notes and tasks are right where you left them." },
  up: { title: "New to Syntra?", body: "Schedule meetings, talk on video and keep your team's notes, decisions and tasks in one place." },
  invite: { title: "You've been invited.", body: "Finish signing in and you'll go straight to your team's workspace." },
} as const;

export default function AuthSky() {
  const reduce = useReducedMotion();
  const path = usePathname() ?? "";
  const kind = path.startsWith("/sign-up") ? "up" : path.startsWith("/accept-invite") ? "invite" : "in";
  const copy = COPY[kind];

  return (
    <aside className="mk relative isolate flex h-[200px] flex-col overflow-hidden rounded-[20px] lg:h-full lg:rounded-[24px]">
      <div aria-hidden className="pointer-events-none absolute inset-0 -z-10">
        <div className="mk-sky absolute inset-0" />
        <div className="mk-rays absolute -inset-x-10 inset-y-0" />
        <div className="mk-sun absolute left-[84%] top-[-6%] aspect-square w-[120%] -translate-x-1/2 -translate-y-1/2" />
        <HeroClouds className="absolute inset-0 h-full w-full" />
        <div className="mk-vignette absolute inset-0" />
      </div>

      <div className="p-5 lg:p-9">
        <Link href="/" aria-label="Syntra home" className="inline-flex rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/60">
          <Wordmark size={30} />
        </Link>
      </div>

      <div className="mt-auto px-5 pb-5 lg:my-auto lg:px-12 lg:pb-0">
        <AnimatePresence mode="wait" initial={false}>
          <motion.div
            key={kind}
            initial={reduce ? false : { opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={reduce ? undefined : { opacity: 0, y: -6 }}
            transition={{ duration: 0.45, ease: [0.16, 1, 0.3, 1] }}
          >
            <p className="max-w-[16ch] text-balance text-[26px] font-semibold leading-[1.08] tracking-[-0.035em] text-content lg:text-[clamp(2.2rem,3.2vw,3.25rem)]">
              {copy.title}
            </p>
            <p className="mt-4 hidden max-w-[34ch] text-[16px] leading-relaxed text-content-2 lg:block">{copy.body}</p>
          </motion.div>
        </AnimatePresence>
      </div>

      <ol className="hidden items-center gap-3 p-9 text-[13px] font-medium text-content-2 lg:flex" aria-label="What Syntra does">
        {["Schedule", "Meet", "Follow up"].map((s, i) => (
          <li key={s} className="flex items-center gap-3">
            <span>
              <span className="mk-meta mr-1.5 text-content-3">{String(i + 1).padStart(2, "0")}</span>
              {s}
            </span>
            {i < 2 && <span aria-hidden className="h-px w-6 bg-[rgb(var(--mk-line)/0.2)]" />}
          </li>
        ))}
      </ol>
    </aside>
  );
}
