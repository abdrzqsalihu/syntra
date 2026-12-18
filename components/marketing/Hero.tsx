"use client";

import { ArrowUpRight, Play } from "lucide-react";
import Link from "next/link";
import { motion, useReducedMotion } from "motion/react";
import type { ReactNode } from "react";

import ProductShowcase from "./ProductShowcase";

const ease = [0.22, 1, 0.36, 1] as const;

/**
 * The opening statement, in the product's own voice: a confident but
 * restrained headline (not an oversized display face), one supporting line
 * naming what makes Syntra different, and the real product as the visual
 * centrepiece -- not a decorative gradient.
 */
export default function Hero({ cta }: { cta: ReactNode }) {
  const reduce = useReducedMotion();
  return (
    <section className="relative overflow-hidden border-b border-hairline bg-canvas pb-16 pt-28 sm:pt-32">
      <div className="mx-auto grid max-w-[1320px] gap-14 px-5 sm:px-8 lg:grid-cols-[minmax(0,0.92fr)_minmax(0,1.08fr)] lg:items-center lg:gap-10">
        <motion.div initial={reduce ? false : { opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.6, ease }}>
          <span className="inline-flex items-center gap-1.5 rounded-full bg-brand/15 px-3 py-1 text-[12px] font-semibold text-content-2">
            <span className="h-1.5 w-1.5 rounded-full bg-brand" /> A workspace built around meetings
          </span>

          <h1 className="mt-5 max-w-[20ch] text-[clamp(2.25rem,4vw,3.5rem)] font-bold leading-[1.08] tracking-head text-content">
            Meetings should leave something behind.
          </h1>

          <p className="mt-5 max-w-[34rem] text-[16px] leading-relaxed text-content-2">
            Syntra isn&apos;t just another video call. Start or schedule a meeting, bring the right people in, and walk away with a recording, the
            decisions you made, and the follow-ups to prove it -- automatically, not typed up after.
          </p>

          <div className="mt-8 flex flex-wrap items-center gap-x-7 gap-y-4">
            {cta}
            <a href="#how" className="group inline-flex items-center gap-2 text-[14.5px] font-semibold text-content-2 transition-colors hover:text-content">
              <span className="grid h-9 w-9 place-items-center rounded-full ring-1 ring-inset ring-hairline-strong transition-colors group-hover:ring-content-3">
                <Play className="h-3.5 w-3.5 fill-current" strokeWidth={0} />
              </span>
              See how it works
            </a>
          </div>
        </motion.div>

        <motion.div
          initial={reduce ? false : { opacity: 0, y: 24 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.7, delay: 0.15, ease }}
          className="relative mx-auto w-full max-w-[560px] lg:mx-0"
        >
          <ProductShowcase />
        </motion.div>
      </div>
    </section>
  );
}

export function ArrowLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <Link href={href} className="group inline-flex items-center gap-1.5 text-[14.5px] font-semibold text-content hover:underline">
      {children}
      <ArrowUpRight className="h-4 w-4 transition-transform duration-200 group-hover:translate-x-0.5 group-hover:-translate-y-0.5" />
    </Link>
  );
}
