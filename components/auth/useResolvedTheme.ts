"use client";

import { useEffect, useState } from "react";

/**
 * The theme actually on screen -- "system" resolved against the OS -- kept
 * in step with the theme attribute on <html>, however it changes. Clerk's
 * components take colours as values, not CSS variables, so the auth pages
 * need to know which palette to hand them.
 */
export function useResolvedTheme(): "light" | "dark" {
  const [theme, setTheme] = useState<"light" | "dark">("dark");

  useEffect(() => {
    const root = document.documentElement;
    const mq = window.matchMedia("(prefers-color-scheme: light)");
    const read = () => {
      const t = root.dataset.theme;
      setTheme(t === "light" || (t === "system" && mq.matches) ? "light" : "dark");
    };
    read();
    const mo = new MutationObserver(read);
    mo.observe(root, { attributes: true, attributeFilter: ["data-theme"] });
    mq.addEventListener("change", read);
    return () => {
      mo.disconnect();
      mq.removeEventListener("change", read);
    };
  }, []);

  return theme;
}
