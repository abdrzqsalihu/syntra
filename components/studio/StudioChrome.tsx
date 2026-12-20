"use client";

import Link from "next/link";
import { forwardRef, type ButtonHTMLAttributes, type ReactNode } from "react";

import { BrandTile } from "@/components/brand/DotMark";
import { clock } from "@/lib/format";
import { useNow } from "@/lib/useNow";
import { cn } from "@/lib/utils";

/** Header used by the door, lobby and end screens: brand tile, context, the clock. */
export function StudioHeader({ label, homeHref = "/dashboard", right }: { label: ReactNode; homeHref?: string; right?: ReactNode }) {
  const now = useNow(10_000);
  return (
    <header className="relative z-10 flex items-center justify-between gap-4 px-5 pb-3 pt-[max(1.25rem,env(safe-area-inset-top))] sm:px-8">
      <div className="flex min-w-0 items-center gap-3">
        <Link href={homeHref} aria-label="Syntra" className="flex items-center gap-2.5">
          <BrandTile size={34} />
          <span className="hidden text-[17px] font-bold tracking-head sm:inline">Syntra</span>
        </Link>
        <span className="hidden h-5 w-px bg-hairline-strong sm:block" />
        <span className="truncate text-[13px] font-semibold text-content-2">{label}</span>
      </div>
      <div className="flex items-center gap-3">
        {right}
        <span className="font-mono text-[12px] tabular-nums text-content-3">{now ? clock(now) : "--:--"}</span>
      </div>
    </header>
  );
}

/**
 * Full-viewport studio surface. With `atmosphere` (the screens before and
 * after a call, never the call itself): the night sky of the site, as a low
 * violet glow from the upper right where the sun sits on the landing page,
 * fading into the studio's dark -- light enough to feel like Syntra, quiet
 * enough to leave the eye on the words.
 */
export function StudioFrame({ children, className, atmosphere = false }: { children: ReactNode; className?: string; atmosphere?: boolean }) {
  return (
    <div className={cn("surface-studio relative isolate flex min-h-dvh flex-col overflow-hidden bg-canvas text-content", className)}>
      {atmosphere && (
        <div aria-hidden className="pointer-events-none absolute inset-0 -z-10">
          <div className="absolute inset-0 bg-[radial-gradient(70%_60%_at_88%_-8%,rgb(143_124_206/0.20),transparent_70%)]" />
          <div className="absolute inset-0 bg-[radial-gradient(50%_40%_at_10%_110%,rgb(118_88_214/0.10),transparent_70%)]" />
        </div>
      )}
      {children}
    </div>
  );
}

export type KeyTone = "idle" | "off" | "on" | "live" | "danger";

/**
 * A control key: a rounded square tile with its label underneath, grouped
 * on the call's control bar. Off states turn red, active states Soft Violet,
 * recording gets the red tally, leave is solid red.
 */
export const ConsoleKey = forwardRef<
  HTMLButtonElement,
  Omit<ButtonHTMLAttributes<HTMLButtonElement>, "children"> & {
    legend: string;
    label: string;
    tone?: KeyTone;
    pressed?: boolean;
    badge?: ReactNode;
    compact?: boolean;
    children: ReactNode;
  }
>(function ConsoleKey({ legend, label, tone = "idle", pressed, badge, compact, className, children, ...rest }, ref) {
  return (
    <button
      ref={ref}
      type="button"
      aria-label={label}
      aria-pressed={pressed}
      className={cn("group/key relative flex shrink-0 select-none flex-col items-center gap-1.5 disabled:pointer-events-none disabled:opacity-35", className)}
      {...rest}
    >
      <span
        className={cn(
          "grid place-items-center rounded-2xl transition-[background-color,color,transform] duration-150 group-active/key:scale-95 [&_svg]:h-[20px] [&_svg]:w-[20px]",
          compact ? "h-11 w-11" : "h-12 w-12",
          tone === "idle" && "bg-tile text-content ring-1 ring-inset ring-hairline group-hover/key:bg-tile/70 group-hover/key:ring-hairline-strong",
          tone === "off" && "bg-danger/15 text-danger ring-1 ring-inset ring-danger/25",
          tone === "on" && "bg-brand/15 text-brand ring-1 ring-inset ring-brand/40",
          tone === "live" && "bg-danger/15 text-danger ring-1 ring-inset ring-danger/40",
          tone === "danger" && "bg-danger text-white  group-hover/key:bg-danger/90"
        )}
      >
        {children}
      </span>
      {!compact && <span className={cn("text-[11px] font-semibold leading-none", tone === "off" || tone === "live" ? "text-danger" : "text-content-2")}>{legend}</span>}
      {badge !== undefined && badge !== null && (
        <span className="absolute -right-1 -top-1 grid h-5 min-w-5 place-items-center rounded-full bg-brand px-1 text-[10px] font-bold text-brand-on ring-2 ring-canvas">{badge}</span>
      )}
    </button>
  );
});
