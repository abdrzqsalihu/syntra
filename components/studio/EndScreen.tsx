"use client";

import { ArrowRight, Clock3, PhoneOff, RotateCcw } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";

import { getMeetingDetail } from "@/actions/meeting-detail.actions";
import { Button } from "@/components/ui/button";
import { durationWords } from "@/lib/format";
import { useEntrance } from "@/lib/motion";

import { StudioFrame, StudioHeader } from "./StudioChrome";

/** After the call: what happened, how long you were in, and where the notes are. */
export default function EndScreen({
  meetingId,
  title,
  ended,
  secondsInRoom,
  guest,
}: {
  meetingId: string;
  title: string;
  ended: boolean;
  secondsInRoom: number;
  guest: boolean;
}) {
  const [record, setRecord] = useState(false);
  const scope = useEntrance<HTMLDivElement>([]);

  useEffect(() => {
    if (guest) return;
    getMeetingDetail(meetingId)
      .then((r) => setRecord(r.ok))
      .catch(() => {});
  }, [guest, meetingId]);

  return (
    <StudioFrame>
      <StudioHeader label={title} homeHref={guest ? "/" : "/dashboard"} />
      <main className="grid flex-1 place-items-center px-4 pb-16 pt-4">
        <div ref={scope} className="w-full max-w-[460px] rounded-[26px] bg-sheet p-7 text-center ring-1 ring-inset ring-hairline sm:p-8">
          <div data-enter className="mx-auto grid h-16 w-16 place-items-center rounded-full bg-danger/15 text-danger">
            <PhoneOff className="h-6 w-6" strokeWidth={1.8} />
          </div>
          <h1 data-enter className="mt-5 text-[24px] font-bold leading-tight tracking-head text-content">
            {ended ? "The meeting has ended" : "You left the meeting"}
          </h1>
          <p data-enter className="mt-1.5 text-[13.5px] text-content-2">
            {title}
          </p>
          {secondsInRoom > 30 && (
            <p data-enter className="mx-auto mt-4 inline-flex items-center gap-2 rounded-full bg-sunken px-3.5 py-1.5 text-[12.5px] font-semibold text-content-2 ring-1 ring-inset ring-hairline">
              <Clock3 className="h-3.5 w-3.5" /> You were in for {durationWords(secondsInRoom)}
            </p>
          )}
          {!guest && record && (
            <p data-enter className="mt-4 text-[12.5px] text-content-3">
              Chat, notes and decisions are saved on the meeting page. Recordings appear there once processed.
            </p>
          )}
          <div data-enter className="mt-7 flex flex-col gap-2">
            {!guest && record && (
              <Button asChild size="xl" className="w-full">
                <Link href={`/meetings/${meetingId}`}>
                  View meeting notes <ArrowRight />
                </Link>
              </Button>
            )}
            {!ended && (
              <Button size="xl" variant="soft" className="w-full" onClick={() => window.location.reload()}>
                <RotateCcw /> Rejoin
              </Button>
            )}
            <Button asChild size="xl" variant="ghost" className="w-full">
              <Link href={guest ? "/" : "/dashboard"}>Back to Syntra</Link>
            </Button>
          </div>
        </div>
      </main>
    </StudioFrame>
  );
}
