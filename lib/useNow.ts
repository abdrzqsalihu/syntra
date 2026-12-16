"use client";

import { useEffect, useState } from "react";

/** The current time, re-rendering every `intervalMs`. null until mounted, so server and client markup agree. */
export function useNow(intervalMs = 1000): Date | null {
  const [now, setNow] = useState<Date | null>(null);
  useEffect(() => {
    setNow(new Date());
    // Align ticks to the wall-clock second so every clock on screen turns over together.
    let t: ReturnType<typeof setInterval> | undefined;
    const first = setTimeout(() => {
      setNow(new Date());
      t = setInterval(() => setNow(new Date()), intervalMs);
    }, intervalMs - (Date.now() % intervalMs));
    return () => {
      clearTimeout(first);
      if (t) clearInterval(t);
    };
  }, [intervalMs]);
  return now;
}
