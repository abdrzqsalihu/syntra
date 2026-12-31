"use client";

import { Check, X } from "lucide-react";
import { useLayoutEffect, useRef } from "react";

import { Avatar } from "@/components/ui/bits";
import type { Knock } from "@/lib/admission";
import { dur, ease, gsap, prefersReducedMotion } from "@/lib/motion";

import { useAdmissions } from "./Admissions";

const SHOWN = 3;

/**
 * Join requests for the host and meeting admins: a floating capsule per
 * person at the top of the stage -- avatar, name, and round deny / let-in
 * buttons -- until someone answers. The first few are shown; the rest are one
 * press away in the People panel, so a queue never covers the call.
 */
export default function KnockBanner({ onReview }: { onReview: () => void }) {
  const { knocks, answer } = useAdmissions();
  const box = useRef<HTMLDivElement>(null);
  const seen = useRef<Set<string>>(new Set());

  useLayoutEffect(() => {
    knocks.slice(0, SHOWN).forEach((k) => {
      if (seen.current.has(k.key)) return;
      seen.current.add(k.key);
      const el = box.current?.querySelector(`[data-knock="${CSS.escape(k.key)}"]`);
      if (el && !prefersReducedMotion()) gsap.from(el, { y: -24, autoAlpha: 0, scale: 0.96, duration: dur.lg, ease: ease.enter });
    });
  }, [knocks]);

  const leave = (k: Knock, allow: boolean) => {
    const el = box.current?.querySelector(`[data-knock="${CSS.escape(k.key)}"]`);
    if (!el || prefersReducedMotion()) return void answer(k, allow);
    gsap.to(el, { y: -16, autoAlpha: 0, scale: 0.97, duration: dur.sm, ease: ease.exit, onComplete: () => void answer(k, allow).then(() => gsap.set(el, { clearProps: "all" })) });
  };

  const more = knocks.length - SHOWN;

  return (
    <div ref={box} role="region" aria-live="polite" aria-label="Requests to join" className="pointer-events-none absolute inset-x-0 top-4 z-30 flex flex-col items-center gap-2 px-3">
      {knocks.slice(0, SHOWN).map((k) => {
        const { name, image, previously } = k.person;
        const back = k.kind === "tried";
        return (
          <div key={k.key} data-knock={k.key} className="pointer-events-auto flex max-w-full items-center gap-3 rounded-full bg-float py-1.5 pl-1.5 pr-1.5 ring-1 ring-hairline-strong">
            <Avatar name={name} src={image} size={38} />
            <div className="min-w-0 pr-2">
              <p className="truncate text-[11px] font-semibold text-content-3">
                {back ? "Tried to come back" : "Request to join"}
                {previously === "removed" && <span className="text-warn"> · Removed earlier</span>}
                {previously === "declined" && " · Turned down earlier"}
              </p>
              <p className="max-w-[12rem] truncate text-[14px] font-bold text-content">{name}</p>
            </div>
            <button onClick={() => leave(k, false)} className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-danger text-white transition-transform hover:scale-105 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70" aria-label={back ? `Keep ${name} out` : `Deny ${name}`}>
              <X className="h-[18px] w-[18px]" strokeWidth={2.4} />
            </button>
            {back ? (
              <button onClick={() => leave(k, true)} className="h-10 shrink-0 rounded-full bg-signal px-4 text-[12.5px] font-bold text-signal-on focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70" aria-label={`Let ${name} ask to join again`}>
                Let them ask
              </button>
            ) : (
              <button onClick={() => leave(k, true)} className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-signal text-signal-on transition-transform hover:scale-105 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70" aria-label={`Let ${name} in`}>
                <Check className="h-[18px] w-[18px]" strokeWidth={2.4} />
              </button>
            )}
          </div>
        );
      })}
      {more > 0 && (
        <button onClick={onReview} className="pointer-events-auto h-9 rounded-full bg-float px-4 text-[12.5px] font-bold text-content ring-1 ring-hairline-strong transition-colors hover:bg-tile">
          {more} more at the door
        </button>
      )}
    </div>
  );
}
