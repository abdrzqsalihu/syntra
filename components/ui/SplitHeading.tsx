"use client";

import { useRef, type ElementType, type ReactNode } from "react";

import { dur, ease, gsap, SplitText, useGSAP } from "@/lib/motion";

/**
 * A headline that rises line by line out of a mask on mount. Use for text
 * that is only known on the client (names, local time): give it a `key` of
 * its text so a change remounts it cleanly instead of fighting the split.
 */
export default function SplitHeading({
  as: Tag = "h1",
  className,
  children,
  delay = 0,
}: {
  as?: ElementType;
  className?: string;
  children: ReactNode;
  delay?: number;
}) {
  const ref = useRef<HTMLElement>(null);
  useGSAP(
    () => {
      const mm = gsap.matchMedia();
      mm.add("(prefers-reduced-motion: no-preference)", () => {
        if (!ref.current) return;
        const split = SplitText.create(ref.current, { type: "lines", mask: "lines", linesClass: "split-line" });
        gsap.from(split.lines, { yPercent: 105, duration: dur.xl, stagger: 0.09, ease: ease.enter, delay });
        return () => split.revert();
      });
      return () => mm.revert();
    },
    { scope: ref }
  );
  return (
    <Tag ref={ref} className={className}>
      {children}
    </Tag>
  );
}
