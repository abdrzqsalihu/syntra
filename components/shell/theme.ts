"use client";

import { useEffect, useState } from "react";

export type ThemeChoice = "dark" | "light" | "system";

const KEY = "syntra-theme";

function read(): ThemeChoice {
  try {
    const t = localStorage.getItem(KEY);
    return t === "light" || t === "system" ? t : "dark";
  } catch {
    return "dark";
  }
}

/** Dark is the default (no stored value); Light and System are stored. Mirrors the pre-paint script in app/layout.tsx. */
export function applyTheme(choice: ThemeChoice) {
  try {
    if (choice === "dark") localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, choice);
  } catch {}
  const root = document.documentElement;
  if (choice === "dark") delete root.dataset.theme;
  else root.dataset.theme = choice;
  window.dispatchEvent(new CustomEvent("syntra-theme", { detail: choice }));
}

export function useTheme(): [ThemeChoice, (c: ThemeChoice) => void] {
  const [choice, setChoice] = useState<ThemeChoice>("dark");
  useEffect(() => {
    setChoice(read());
    const on = (e: Event) => setChoice((e as CustomEvent<ThemeChoice>).detail);
    window.addEventListener("syntra-theme", on);
    return () => window.removeEventListener("syntra-theme", on);
  }, []);
  return [choice, applyTheme];
}

export const THEME_LABEL: Record<ThemeChoice, string> = {
  dark: "Dark",
  light: "Light",
  system: "Match system",
};
