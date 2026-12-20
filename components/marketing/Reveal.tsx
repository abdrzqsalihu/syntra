"use client";

import { motion, useReducedMotion } from "motion/react";
import type { ReactNode } from "react";

import { DUR, EASE } from "./motion";

/**
 * The one entrance used for section openings: a short rise as the block
 * first comes into view, once. Used sparingly -- for the start of a section
 * or a product frame, not every paragraph -- and never delays interaction.
 */
export default function Reveal({ children, delay = 0, className }: { children: ReactNode; delay?: number; className?: string }) {
  const reduce = useReducedMotion();
  return (
    <motion.div
      className={className}
      initial={reduce ? false : { opacity: 0, y: 20 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, margin: "-10% 0px" }}
      transition={{ duration: DUR.enter, delay, ease: EASE.out }}
    >
      {children}
    </motion.div>
  );
}
