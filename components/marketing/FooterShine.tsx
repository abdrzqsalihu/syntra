"use client";

import { useMotionTemplate, useMotionValue, useReducedMotion, useSpring, motion } from "motion/react";
import type { ReactNode } from "react";

/**
 * The footer's quiet light. A fine highlight runs along the top edge and a
 * faint glow sits behind the brand; the large wordmark at the bottom carries
 * a soft sheen that follows the pointer across the footer, slowly. It is the
 * one place the page lets a detail respond for its own sake, so it stays
 * small: low opacity, slow spring, still on touch and for reduced motion.
 */
export default function FooterShine({ children }: { children: ReactNode }) {
  const reduce = useReducedMotion();
  const x = useMotionValue(50);
  const sx = useSpring(x, { stiffness: 50, damping: 20 });
  const mask = useMotionTemplate`radial-gradient(34% 120% at ${sx}% 60%, #000 0%, transparent 70%)`;

  return (
    <footer
      className="relative overflow-hidden"
      onPointerMove={(e) => {
        if (reduce || e.pointerType !== "mouse") return;
        const r = e.currentTarget.getBoundingClientRect();
        x.set(((e.clientX - r.left) / r.width) * 100);
      }}
    >
      <div aria-hidden className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-[rgb(var(--mk-line)/0.16)] to-transparent" />
      <div aria-hidden className="pointer-events-none absolute -left-[10%] top-0 h-[420px] w-[60%] bg-[radial-gradient(50%_50%_at_30%_30%,rgb(143_124_206/0.10),transparent_70%)]" />

      {children}

      {/* the wordmark, full width, settling below the edge */}
      <div aria-hidden className="pointer-events-none relative mx-auto max-w-[1320px] select-none px-5 sm:px-8 2xl:max-w-[1440px]">
        <p className="-mb-[0.2em] text-center text-[clamp(5rem,23.5vw,21rem)] font-semibold leading-[0.8] tracking-[-0.06em] text-content opacity-[0.06]">Syntra</p>
        <motion.p
          className="absolute inset-x-5 top-0 -mb-[0.2em] bg-gradient-to-b from-[#B9B0E8] via-[#8F7CCE] to-transparent bg-clip-text text-center text-[clamp(5rem,23.5vw,21rem)] font-semibold leading-[0.8] tracking-[-0.06em] text-transparent opacity-40 sm:inset-x-8"
          style={{ WebkitMaskImage: mask, maskImage: mask }}
        >
          Syntra
        </motion.p>
      </div>
    </footer>
  );
}
