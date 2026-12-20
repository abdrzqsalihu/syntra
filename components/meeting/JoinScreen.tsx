"use client";

import { Link2 } from "lucide-react";
import type { ReactNode } from "react";

import { StudioFrame, StudioHeader } from "@/components/studio/StudioChrome";
import { cn } from "@/lib/utils";

export type JoinTone = "neutral" | "waiting" | "live" | "stop";

/**
 * Every screen between a meeting link and the call -- asking to join,
 * waiting to be let in, declined, not found, connection trouble, and the
 * screen after you leave -- shares this one composition, so moving between
 * them reads as the same place changing state rather than a series of cards.
 *
 * No card: an open column on the studio surface, left-aligned. A status line
 * says where you stand, the meeting's name is the title, one sentence says
 * what happens next, the meeting's own link sits underneath so you know
 * you're in the right place, and below that the single thing you can do.
 * States rise in as they change (a CSS entrance, restarted per state, so a
 * re-render mid-way -- the waiting timer ticks every second -- can never
 * leave a line half-faded).
 */
export default function JoinScreen({
  stateKey,
  label,
  homeHref,
  tone = "neutral",
  status,
  title,
  body,
  link,
  children,
}: {
  stateKey: string;
  label: ReactNode;
  homeHref: string;
  tone?: JoinTone;
  status: ReactNode;
  title: ReactNode;
  body?: ReactNode;
  /** The meeting's short link, shown as reassurance. */
  link?: string;
  children?: ReactNode;
}) {
  return (
    <StudioFrame atmosphere>
      <StudioHeader label={label} homeHref={homeHref} />
      <main className="flex flex-1 items-center px-5 pb-16 pt-6 sm:px-8">
        <div key={stateKey} className="mx-auto w-full max-w-[540px]">
          <p className="join-in [animation-delay:0ms] flex items-center gap-2 text-[13px] font-medium text-content-2">
            <span
              aria-hidden
              className={cn(
                "h-2 w-2 rounded-full",
                tone === "neutral" && "bg-brand",
                tone === "waiting" && "animate-pulse bg-warn",
                tone === "live" && "bg-ok",
                tone === "stop" && "bg-content-3"
              )}
            />
            {status}
          </p>
          <h1 className="join-in [animation-delay:60ms] mt-4 text-balance text-[clamp(2rem,6vw,2.75rem)] font-semibold leading-[1.05] tracking-[-0.035em] text-content">
            {title}
          </h1>
          {body && (
            <p className="join-in [animation-delay:120ms] mt-4 max-w-[44ch] text-[15px] leading-relaxed text-content-2">
              {body}
            </p>
          )}
          {link && (
            <p className="join-in [animation-delay:180ms] mt-5 flex min-w-0 items-center gap-2 text-content-3">
              <Link2 className="h-3.5 w-3.5 shrink-0" aria-hidden />
              <span className="truncate font-mono text-[12.5px]">{link.replace(/^https?:\/\//, "")}</span>
            </p>
          )}
          {children && (
            <div className="join-in [animation-delay:240ms] mt-9 border-t border-hairline pt-7">
              {children}
            </div>
          )}
        </div>
      </main>
    </StudioFrame>
  );
}
