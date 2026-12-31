"use client";

import { ArrowLeft, ArrowRight, RotateCcw } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";

import { getMeetingDetail } from "@/actions/meeting-detail.actions";
import JoinScreen from "@/components/meeting/JoinScreen";
import { durationWords } from "@/lib/format";

import { useOptionalMeetingInfo } from "./MeetingContext";

/**
 * After the call, in the same open composition as everything before it:
 * whether it ended or you left, how long you were in, and -- for members --
 * the way to the meeting's page, where its notes, decisions and tasks are.
 */
export default function EndScreen({
  meetingId,
  title,
  ended,
  removed = false,
  secondsInRoom,
  guest,
}: {
  meetingId: string;
  title: string;
  ended: boolean;
  /** The host took them out of the meeting. */
  removed?: boolean;
  secondsInRoom: number;
  guest: boolean;
}) {
  const [record, setRecord] = useState(false);
  const link = useOptionalMeetingInfo()?.link;

  useEffect(() => {
    if (guest) return;
    getMeetingDetail(meetingId)
      .then((r) => setRecord(r.ok))
      .catch(() => {});
  }, [guest, meetingId]);

  const home = guest ? "/" : "/dashboard";
  const time = secondsInRoom > 30 ? `You were in for ${durationWords(secondsInRoom)}.` : "";
  const body = removed
    ? "The host took you out of this meeting. You can only come back if they allow it."
    : !guest && record
      ? `${time} The chat, notes and decisions are on the meeting's page, and the recording appears there once it's processed.`.trim()
      : time || "Thanks for joining.";

  return (
    <JoinScreen
      stateKey={ended ? "ended" : removed ? "removed" : "left"}
      label={title}
      homeHref={home}
      tone="stop"
      status={ended ? "Meeting ended" : removed ? "Removed by the host" : "You left the meeting"}
      title={title}
      body={body}
      link={ended ? undefined : link}
    >
      <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap">
        {!guest && record && (
          <Link
            href={`/meetings/${meetingId}`}
            className="mk-btn-primary inline-flex h-12 items-center justify-center gap-2 rounded-[12px] px-6 text-[15px] font-medium text-white transition-[filter,transform] duration-150 active:translate-y-px focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-signal/60 focus-visible:ring-offset-2 focus-visible:ring-offset-canvas"
          >
            Open the meeting page <ArrowRight className="h-4 w-4" aria-hidden />
          </Link>
        )}
        {!ended && (
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="inline-flex h-12 items-center justify-center gap-2 rounded-[12px] border border-hairline-strong px-6 text-[15px] font-medium text-content transition-[background-color,transform] duration-150 hover:bg-content/[0.05] active:translate-y-px focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/60"
          >
            <RotateCcw className="h-4 w-4" aria-hidden /> {removed ? "Check if you can come back" : "Rejoin"}
          </button>
        )}
      </div>
      <div className="mt-4">
        <Link href={home} className="inline-flex h-10 items-center gap-1.5 rounded-lg text-[14px] font-medium text-content-2 transition-colors hover:text-content focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/60">
          <ArrowLeft className="h-4 w-4" aria-hidden /> Back to Syntra
        </Link>
      </div>
    </JoinScreen>
  );
}
