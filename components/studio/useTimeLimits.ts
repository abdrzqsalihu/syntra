"use client";

import { useEffect, useRef, useState } from "react";

import { PLANS } from "@/lib/billing/plans";

import { useMeetingInfo } from "./MeetingContext";

const WARN_CALL_S = 10 * 60;
const WARN_RECORDING_S = 5 * 60;

/**
 * Warns before the call or its recording runs out of time, and asks the
 * server to act when it does. The server keeps the time: it says how many
 * seconds are left, and only that is counted down here, so a wrong clock or a
 * reload changes nothing. Everyone in the call asks, so no one page is relied on.
 */
export function useTimeLimits(isRecording: boolean): string | null {
  const { meetingId, moderation } = useMeetingInfo();
  const [ends, setEnds] = useState<{ call: number | null; recording: number | null }>({ call: null, recording: null });
  const [now, setNow] = useState(() => performance.now());
  const limits = useRef(moderation.limits);
  limits.current = moderation.limits;

  useEffect(() => {
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;
    const check = async () => {
      let wait = 60;
      try {
        const r = await limits.current(meetingId);
        if (stopped) return;
        const at = performance.now();
        setNow(at);
        setEnds({ call: r.endsInS === null ? null : at + r.endsInS * 1000, recording: r.recordingEndsInS === null ? null : at + r.recordingEndsInS * 1000 });
        const next = [r.endsInS, r.recordingEndsInS].filter((s): s is number => s !== null);
        // Ask again just after the next limit, spread out so a full call doesn't ask all at once.
        if (next.length) wait = Math.max(10, Math.min(...next) + 1 + Math.random() * 4);
      } catch {
        if (stopped) return; // offline for a moment: ask again in a minute
      }
      timer = setTimeout(check, Math.min(wait, 30 * 60) * 1000);
    };
    // Joining and starting a recording reach the server through Stream a moment later.
    timer = setTimeout(check, 3000 + Math.random() * 3000);
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [meetingId, isRecording]);

  const callLeft = ends.call === null ? Infinity : (ends.call - now) / 1000;
  const recordingLeft = !isRecording || ends.recording === null ? Infinity : (ends.recording - now) / 1000;

  // Ticks only once a warning is near.
  const soon = Math.min(callLeft - WARN_CALL_S, recordingLeft - WARN_RECORDING_S);
  useEffect(() => {
    if (soon === Infinity) return;
    const t = setTimeout(() => setNow(performance.now()), soon > 0 ? Math.min(soon * 1000 + 100, 2 ** 31 - 1) : 10_000);
    return () => clearTimeout(t);
  }, [soon]);

  const minutes = (s: number) => (s <= 60 ? "in less than a minute" : `in ${Math.ceil(s / 60)} minutes`);
  if (callLeft <= WARN_CALL_S) return `This call reaches its ${PLANS.free.limits.maxMeetingDurationMinutes / 60}-hour limit and ends ${minutes(callLeft)}.`;
  if (recordingLeft <= WARN_RECORDING_S) return `Recording stops ${minutes(recordingLeft)}: this month's recording hours are used up.`;
  return null;
}
