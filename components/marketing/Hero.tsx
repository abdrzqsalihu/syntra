"use client";

import Link from "next/link";
import { motion, useMotionValue, useReducedMotion, useScroll, useSpring, useTransform } from "motion/react";
import { useRef, type ReactNode } from "react";

import HeroClouds from "./HeroClouds";
import MeetingTimeline from "./MeetingTimeline";
import { STEPS, StepSwitcher, useStep } from "./ModeContext";
import { EASE } from "./motion";
import ProximityWeight from "./ProximityWeight";

/**
 * The opening says what Syntra is in one plain line -- video meetings for
 * teams, with notes and tasks built in -- the call set light, the work heavy. Under the
 * actions sits the proof, as an object rather than a screenshot: one real
 * meeting's whole life, scheduled, held and followed up, playing through
 * once and then left for the visitor to drag through. Clouds gather around
 * the clear sky the headline sits in (HeroClouds); a soft light drifts toward the pointer;
 * below, the product window is already rising into view.
 */
export default function Hero({ cta }: { cta: ReactNode }) {
  const reduce = useReducedMotion();
  const ref = useRef<HTMLElement>(null);
  const { step, docked } = useStep();

  // The copy steps back as the window rises beneath it.
  const { scrollYProgress } = useScroll({ target: ref, offset: ["start start", "end start"] });
  const fade = useTransform(scrollYProgress, [0.25, 0.85], reduce ? [1, 1] : [1, 0]);
  const lift = useTransform(scrollYProgress, [0, 1], reduce ? [0, 0] : [0, -50]);

  // A light under the sky that leans toward the pointer, slowly.
  const px = useMotionValue(0.5);
  const py = useMotionValue(0.35);
  const sx = useSpring(px, { stiffness: 40, damping: 18 });
  const sy = useSpring(py, { stiffness: 40, damping: 18 });
  const lx = useTransform(sx, (v) => `${(v - 0.5) * 28}%`);
  const ly = useTransform(sy, (v) => `${(v - 0.35) * 20}%`);

  const rise = (d: number) =>
    reduce ? {} : { initial: { opacity: 0, y: 14 }, animate: { opacity: 1, y: 0 }, transition: { duration: 0.9, delay: d, ease: EASE.out } };

  return (
    <section
      ref={ref}
      onPointerMove={(e) => {
        if (reduce || e.pointerType !== "mouse") return;
        const r = e.currentTarget.getBoundingClientRect();
        px.set((e.clientX - r.left) / r.width);
        py.set((e.clientY - r.top) / r.height);
      }}
      className="relative px-5 pb-12 pt-12 sm:pt-16 lg:pb-14 lg:pt-16 2xl:pt-20"
    >
      <div aria-hidden className="pointer-events-none absolute inset-0 overflow-hidden rounded-t-[24px] lg:rounded-t-[28px]">
        <div className="mk-sky absolute inset-0" />
        <div className="mk-rays absolute -inset-x-10 inset-y-0" />
        <div className="mk-sun absolute left-[84%] top-[-6%] aspect-square w-[75%] -translate-x-1/2 -translate-y-1/2" />
        {/* clouds in front of the sun, so its light comes from behind them */}
        <HeroClouds className="absolute inset-0 h-full w-full" />
        <motion.div
          className="absolute left-1/2 top-[30%] aspect-square w-[58%] -translate-x-1/2 -translate-y-1/2 rounded-full"
          style={{ x: lx, y: ly, background: "radial-gradient(closest-side, rgb(185 176 232 / 0.16), transparent 70%)" }}
        />
        <div className="mk-vignette absolute inset-0" />
        <div className="mk-ground absolute inset-x-0 bottom-0 h-[30%]" />
      </div>

      <motion.div style={{ opacity: fade, y: lift }} className="relative mx-auto flex max-w-[1240px] flex-col items-center text-center">
        <motion.div {...rise(0.05)} className="mb-7 flex h-10 items-center sm:mb-8">
          {!docked && <StepSwitcher where="hero" />}
        </motion.div>

        <motion.h1
          {...rise(0.12)}
          className="flex flex-col items-center text-[clamp(2.05rem,9.4vw,2.6rem)] leading-[1.02] tracking-[-0.045em] sm:text-[clamp(2.6rem,5.2vw,5.5rem)] sm:leading-[0.95] sm:tracking-[-0.05em]"
        >
          <ProximityWeight text="Video meetings for teams," className="font-light text-content-2" />
          <span className="max-w-full text-balance font-semibold text-content">
            with notes and tasks built in.
          </span>
        </motion.h1>

        <motion.p {...rise(0.22)} className="mk-lead mt-5 max-w-[660px] text-balance sm:mt-7 sm:text-[17px]">
          Schedule a meeting or start one now. Talk on video, share your screen and chat, then keep the notes, decisions and tasks from every call in one place for your team.
        </motion.p>

        <motion.div {...rise(0.32)} className="mt-7 w-full sm:mt-9 sm:w-auto">
          {cta}
        </motion.div>

        <motion.p {...rise(0.4)} className="mt-5 text-[13px] text-content-3 sm:mt-6 sm:text-[13.5px]">
          Already using Syntra?{" "}
          <Link href="/sign-in" className="rounded-sm text-content underline decoration-[rgb(var(--mk-line)/0.3)] underline-offset-4 transition-colors hover:decoration-content focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/60">
            Log in
          </Link>
        </motion.p>

        {/* the proof: one meeting on its clock, the follow-up filling in */}
        <motion.div {...rise(0.5)} className="mt-10 w-full max-w-[1000px] sm:mt-12">
          <MeetingTimeline />
        </motion.div>
      </motion.div>
      <span className="sr-only" aria-live="polite">
        {step ? `Showing: ${STEPS.find((s) => s.id === step)?.label}` : ""}
      </span>
    </section>
  );
}
