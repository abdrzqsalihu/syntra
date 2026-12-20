"use client";

import { useCallStateHooks } from "@stream-io/video-react-sdk";
import { useEffect, useRef } from "react";

import { cn } from "@/lib/utils";

/**
 * A seven-segment input meter driven straight from the microphone stream
 * (Web Audio analyser, written to the DOM each frame -- no React renders).
 */
export default function MicLevel({ className }: { className?: string }) {
  const { useMicrophoneState } = useCallStateHooks();
  const { mediaStream, optionsAwareIsMute } = useMicrophoneState();
  const bars = useRef<(HTMLSpanElement | null)[]>([]);

  useEffect(() => {
    if (!mediaStream || optionsAwareIsMute) {
      bars.current.forEach((b) => b && (b.style.opacity = "0.18"));
      return;
    }
    const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    const ctx = new Ctx();
    const src = ctx.createMediaStreamSource(mediaStream);
    const analyser = ctx.createAnalyser();
    analyser.fftSize = 512;
    src.connect(analyser);
    const data = new Uint8Array(analyser.fftSize);
    let raf = 0;
    let level = 0;
    const tick = () => {
      analyser.getByteTimeDomainData(data);
      let sum = 0;
      for (let i = 0; i < data.length; i++) {
        const v = (data[i] - 128) / 128;
        sum += v * v;
      }
      const rms = Math.sqrt(sum / data.length);
      level = Math.max(rms * 4.2, level * 0.86); // fast attack, slow release
      const lit = Math.round(Math.min(1, level) * bars.current.length);
      bars.current.forEach((b, i) => {
        if (!b) return;
        b.style.opacity = i < lit ? "1" : "0.18";
      });
      raf = requestAnimationFrame(tick);
    };
    tick();
    return () => {
      cancelAnimationFrame(raf);
      src.disconnect();
      ctx.close().catch(() => {});
    };
  }, [mediaStream, optionsAwareIsMute]);

  return (
    <span className={cn("inline-flex items-end gap-[3px]", className)} aria-hidden>
      {Array.from({ length: 7 }).map((_, i) => (
        <span
          key={i}
          ref={(el) => void (bars.current[i] = el)}
          className={cn("w-[3px] rounded-full transition-opacity duration-75", i >= 5 ? "bg-warn" : "bg-ok")}
          style={{ height: 4 + i * 2, opacity: 0.18 }}
        />
      ))}
    </span>
  );
}
