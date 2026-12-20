import React from "react";
import { cn } from "@/lib/utils";
import { DotMark } from "@/components/brand/DotMark";

/**
 * Centered loading state: the brand mark breathing pair by pair. Fills the
 * available area by default; `fullscreen` covers the viewport in the room's
 * dark studio surface (used while the call client connects).
 */
function Loader({ fullscreen = false, label = "Loading" }: { fullscreen?: boolean; label?: string }) {
  return (
    <div
      role="status"
      aria-live="polite"
      className={cn(
        "flex w-full flex-col items-center justify-center gap-4",
        fullscreen ? "surface-studio h-dvh" : "min-h-[45vh] text-content-3"
      )}
    >
      <DotMark size={28} animated className={fullscreen ? "text-content-2" : undefined} />
      {/* full-screen waits (opening a meeting) say what's happening; inline ones stay quiet */}
      <span className={fullscreen ? "text-[13.5px] text-content-3" : "sr-only"}>{label}</span>
    </div>
  );
}

export default Loader;
