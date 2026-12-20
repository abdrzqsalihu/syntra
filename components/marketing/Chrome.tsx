import { ChevronLeft, ChevronRight, Lock } from "lucide-react";
import type { ReactNode } from "react";

import { cn } from "@/lib/utils";

/**
 * Presentation pieces shared by the product showcases: the browser window
 * (Syntra is a web app), the wallpaper it can sit on, and the section heading.
 */

export function BrowserWindow({ url, children, className }: { url: ReactNode; children: ReactNode; className?: string }) {
  return (
    <div className={cn("mk-window overflow-hidden rounded-[14px] bg-sheet", className)}>
      <div className="flex h-11 items-center gap-3 border-b border-hairline bg-sunken px-4" aria-hidden>
        <span className="flex gap-1.5">
          <i className="h-3 w-3 rounded-full bg-[#ff5f57]" />
          <i className="h-3 w-3 rounded-full bg-[#febc2e]" />
          <i className="h-3 w-3 rounded-full bg-[#28c840]" />
        </span>
        <span className="hidden items-center gap-1 text-content-3 sm:flex">
          <ChevronLeft className="h-4 w-4" />
          <ChevronRight className="h-4 w-4" />
        </span>
        <span className="mx-auto flex h-7 min-w-0 max-w-[60%] items-center gap-1.5 rounded-lg bg-sheet px-3 text-[12px] text-content-2 ring-1 ring-inset ring-hairline">
          <Lock className="h-3 w-3 shrink-0" />
          <span className="relative min-w-0 truncate">{url}</span>
        </span>
        <span className="hidden w-[60px] sm:block" />
      </div>
      {children}
    </div>
  );
}

/** The scene a product window is set on: a lavender-dusk wallpaper, day or night with the theme. */
export function Wallpaper({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cn("mk-wall relative overflow-hidden rounded-[18px] p-3 sm:p-8 lg:p-12 xl:p-14", className)}>{children}</div>;
}

/**
 * A section's heading as one sentence in two tones: the statement in full
 * ink, its continuation receding. Hierarchy comes from contrast inside a
 * single line of thought, not from an eyebrow, a headline and a paragraph
 * stacked on top of each other.
 */
export function SectionHead({ statement, continuation, className }: { statement: ReactNode; continuation: ReactNode; className?: string }) {
  return (
    <h2 className={cn("mk-h2 max-w-[34ch] text-content", className)}>
      {statement} <span className="text-content-3">{continuation}</span>
    </h2>
  );
}
