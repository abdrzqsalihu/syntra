"use client";

import type { ReactNode } from "react";

import { dur, ease, gsap, useGSAP } from "@/lib/motion";
import { useRef } from "react";

/**
 * Route change transition. A template remounts on every navigation, so the
 * new page settles onto the sheet: a short lift and fade for the whole page,
 * while each page's own useEntrance timeline choreographs its contents.
 */
export default function Template({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useGSAP(
    () => {
      const mm = gsap.matchMedia();
      mm.add("(prefers-reduced-motion: no-preference)", () => {
        gsap.from(ref.current, { autoAlpha: 0, y: 8, duration: dur.md, ease: ease.enter, clearProps: "all" });
      });
      return () => mm.revert();
    },
    { scope: ref }
  );
  return <div ref={ref}>{children}</div>;
}
