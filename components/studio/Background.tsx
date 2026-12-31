"use client";

import { BackgroundFiltersProvider, useBackgroundFilters } from "@stream-io/video-react-sdk";
import { useEffect, useRef } from "react";

import { useToast } from "@/hooks/use-toast";
import { cn } from "@/lib/utils";

import { useMeetingInfo, type Background } from "./MeetingContext";

const CHOICES: { id: Background; label: string }[] = [
  { id: "none", label: "None" },
  { id: "light", label: "Light blur" },
  { id: "strong", label: "Strong blur" },
];
const LOAD_MS = 20_000;

/** The background choice, kept in this browser and used from the waiting room through to the call. */
export function BackgroundPicker() {
  const { background, setBackground } = useMeetingInfo();
  return (
    <fieldset>
      <legend className="mb-2 text-[13px] font-medium text-content-2">Background</legend>
      <div className="flex gap-1.5">
        {CHOICES.map((c) => (
          <label
            key={c.id}
            className={cn(
              "flex h-10 flex-1 cursor-pointer items-center justify-center rounded-lg text-[13px] font-medium ring-1 ring-inset transition-colors has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-brand",
              background === c.id ? "bg-brand/[0.18] text-content ring-brand/40" : "bg-sunken text-content-2 ring-hairline hover:text-content"
            )}
          >
            <input type="radio" name="syntra-background" className="sr-only" checked={background === c.id} onChange={() => setBackground(c.id)} />
            {c.label}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

function Blur({ level, onUnavailable }: { level: "light" | "strong"; onUnavailable: () => void }) {
  const { isReady, applyBackgroundBlurFilter } = useBackgroundFilters();
  const fail = useRef(onUnavailable);
  fail.current = onUnavailable;
  useEffect(() => applyBackgroundBlurFilter(level === "light" ? "low" : "high"), [level, applyBackgroundBlurFilter]);
  // The SDK reports neither an unsupported browser nor a failed download: not being ready is the only sign.
  useEffect(() => {
    if (isReady) return;
    const t = setTimeout(() => fail.current(), LOAD_MS);
    return () => clearTimeout(t);
  }, [isReady]);
  return null;
}

/** Applies the chosen background to the camera of the surrounding call. Loads nothing until one is chosen. */
export function BackgroundEffect() {
  const { background, setBackground } = useMeetingInfo();
  const { toast } = useToast();
  if (background === "none") return null;
  const stop = () => {
    setBackground("none");
    toast({ title: "Background blur isn't available", description: "This browser or device couldn't run it. Your camera shows your real background.", variant: "destructive" });
  };
  return (
    <BackgroundFiltersProvider backgroundFilter="blur" backgroundBlurLevel={background === "light" ? "low" : "high"} onError={stop}>
      <Blur level={background} onUnavailable={stop} />
    </BackgroundFiltersProvider>
  );
}
