"use client";

import { cn } from "@/lib/utils";

/**
 * Syntra's menu mark, drawn rather than taken from an icon set: two lines,
 * the lower one short and set to the right, like the last line of a
 * paragraph. Hovering the button lets it reach full length, a small "there's
 * more here"; opening swings both into an even ×, the top line leading the
 * bottom by a beat. Inherits the button's colour, so it follows the theme.
 * Reduced motion keeps the change but drops the travel.
 */
export default function MenuMark({ open }: { open: boolean }) {
  const bar = cn(
    "absolute h-[1.75px] rounded-full bg-current transition-[transform,width,left,top] duration-500 [transition-timing-function:cubic-bezier(0.65,0,0.35,1)] motion-reduce:duration-0"
  );
  return (
    <span aria-hidden className="relative block h-5 w-5">
      <span className={bar} style={open ? { left: 2, top: 9.1, width: 16, transform: "rotate(45deg)" } : { left: 1, top: 6.25, width: 18 }} />
      <span
        className={cn(bar, !open && "group-hover/menu:!left-[1px] group-hover/menu:!w-[18px]")}
        style={open ? { left: 2, top: 9.1, width: 16, transform: "rotate(-45deg)", transitionDelay: "40ms" } : { left: 8, top: 12, width: 11 }}
      />
    </span>
  );
}
