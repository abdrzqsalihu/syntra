"use client";

import { useUser } from "@clerk/nextjs";
import { useCall, useCallStateHooks } from "@stream-io/video-react-sdk";
import { ArrowLeft, ArrowRight, Copy, Settings2 } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";

import { releaseDevices } from "@/components/meeting/releaseDevices";
import { AvatarStack } from "@/components/ui/bits";
import { useToast } from "@/hooks/use-toast";
import { dur, ease, gsap, prefersReducedMotion, pulse, useEntrance } from "@/lib/motion";
import { cn } from "@/lib/utils";

import { DeviceNotice, DevicePickers, DeviceStage, useDevices } from "./DeviceSetup";
import { useMeetingInfo } from "./MeetingContext";
import { StudioFrame, StudioHeader } from "./StudioChrome";

/**
 * The lobby: your preview large on the left; on the right, in the same open
 * column as the door before it (no card), the meeting, who's already inside,
 * your devices and one button. Entering expands the preview to fill the
 * screen before the room takes over, so the transition reads as walking in.
 * If the browser is blocking the camera or microphone, it says how to fix
 * that and offers to ask again.
 */
export default function Lobby({ onJoined, guest = false }: { onJoined: () => void; guest?: boolean }) {
  const call = useCall();
  const { user } = useUser();
  const { toast } = useToast();
  const { link, meetingId, moderation, setup } = useMeetingInfo();
  const [joining, setJoining] = useState(false);
  const [devices, setDevices] = useState(false);
  const joinedRef = useRef(false);
  const mirror = useRef<HTMLDivElement>(null);
  const side = useRef<HTMLDivElement>(null);
  const copyRef = useRef<HTMLButtonElement>(null);
  const scope = useEntrance<HTMLDivElement>([]);

  if (!call) throw new Error("Lobby must be rendered inside <StreamCall>");

  const { useCallCustomData, useCallSession, useCallCreatedBy } = useCallStateHooks();
  const own = useDevices();
  const { start } = own;
  const custom = useCallCustomData();
  const session = useCallSession();
  const createdBy = useCallCreatedBy();

  useEffect(() => {
    // As they were left in the waiting room, or both on.
    start(setup.current ?? undefined);
    // Leaving the lobby without joining must turn the camera and mic back off.
    return () => {
      if (!joinedRef.current) releaseDevices(call);
    };
  }, [call, start, setup]);

  useEffect(() => {
    if (!mirror.current || prefersReducedMotion()) return;
    // fromTo, not from: Strict Mode runs this twice, and a second from() would capture the hidden state as its end.
    gsap.fromTo(mirror.current, { scale: 0.96, autoAlpha: 0 }, { scale: 1, autoAlpha: 1, duration: dur.lg, ease: ease.enter });
  }, []);

  const name = user?.fullName || user?.username || "You";
  const title = (custom?.description as string | undefined) || "Meeting";
  const inside = (session?.participants ?? []).filter((p) => p.user.id !== call.currentUserId);
  const hostName = createdBy?.name || createdBy?.id;

  const join = async () => {
    setJoining(true);
    try {
      // A place in the call is taken on the server first; joining without one ends with being put out again.
      const place = await moderation.prepareToJoin(meetingId);
      if (!place.ok) {
        toast({ title: place.title, description: place.message, variant: "destructive" });
        setJoining(false);
        return;
      }
      await call.join();
      joinedRef.current = true;
      if (prefersReducedMotion() || !mirror.current) return onJoined();
      const r = mirror.current.getBoundingClientRect();
      gsap
        .timeline({ onComplete: onJoined })
        .to(side.current, { autoAlpha: 0, x: 24, duration: dur.sm, ease: ease.exit })
        .to(
          mirror.current,
          {
            x: window.innerWidth / 2 - (r.left + r.width / 2),
            y: window.innerHeight / 2 - (r.top + r.height / 2),
            scaleX: window.innerWidth / r.width,
            scaleY: window.innerHeight / r.height,
            borderRadius: 0,
            duration: dur.lg,
            ease: ease.move,
          },
          "<0.05"
        )
        .to(mirror.current, { autoAlpha: 0, duration: dur.sm, ease: ease.exit }, "-=0.15");
    } catch (e) {
      console.error(e);
      toast({ title: "Couldn't join the meeting", description: "Check your connection and try again.", variant: "destructive" });
      setJoining(false);
    }
  };

  const copyLink = async () => {
    await navigator.clipboard.writeText(link);
    pulse(copyRef.current);
    toast({ title: "Invite link copied" });
  };

  return (
    <StudioFrame atmosphere>
      <StudioHeader
        label="Ready to join?"
        homeHref={guest ? "/" : "/dashboard"}
        right={
          <Link href={guest ? "/" : "/dashboard"} className="hidden h-9 items-center gap-1.5 rounded-lg px-2 text-[13px] font-medium text-content-2 transition-colors hover:text-content sm:inline-flex">
            <ArrowLeft className="h-4 w-4" /> Back to Syntra
          </Link>
        }
      />

      <main ref={scope} className="relative mx-auto grid w-full max-w-[1400px] flex-1 content-center gap-6 px-4 pb-36 pt-2 sm:px-8 lg:grid-cols-[minmax(0,1fr)_380px] lg:gap-12 lg:pb-10">
        <section aria-label="Camera preview" className="min-w-0">
          <DeviceStage ref={mirror} devices={own} name={name} image={user?.imageUrl} className="aspect-[4/5] sm:aspect-video">
            <button type="button" onClick={() => setDevices((v) => !v)} className="grid h-12 w-12 place-items-center rounded-full bg-black/55 text-white backdrop-blur lg:hidden" aria-label="Audio and video settings" aria-pressed={devices}>
              <Settings2 className="h-5 w-5" />
            </button>
          </DeviceStage>
          <DeviceNotice devices={own} />
        </section>

        <section ref={side} className="flex min-w-0 flex-col lg:py-2">
          <p data-enter className="flex items-center gap-2 text-[13px] font-medium text-content-2">
            <span aria-hidden className={cn("h-2 w-2 rounded-full", inside.length ? "bg-ok" : "bg-brand")} />
            {hostName ? `Hosted by ${hostName}` : "Meeting"}
          </p>
          <h1 data-enter className="mt-3 text-balance text-[clamp(1.75rem,3vw,2.25rem)] font-semibold leading-[1.08] tracking-[-0.035em] text-content">
            {title}
          </h1>
          <div data-enter className="mt-6 flex items-center gap-3 border-y border-hairline py-4">
            {inside.length > 0 ? (
              <>
                <AvatarStack people={inside.map((p) => ({ name: p.user.name || p.user.id, image: p.user.image }))} max={4} size={30} />
                <span className="text-[14px] text-content-2">{inside.length === 1 ? `${inside[0].user.name || "Someone"} is already here` : `${inside.length} people are already here`}</span>
              </>
            ) : (
              <span className="text-[14px] text-content-2">No one else is here yet. You&apos;ll be the first.</span>
            )}
          </div>

          <div data-enter className={cn("mt-6 space-y-4 lg:block", devices ? "block" : "hidden")}>
            <p className="text-[13px] font-medium text-content-2">Devices</p>
            <DevicePickers />
          </div>

          <div data-enter className="fixed inset-x-0 bottom-0 z-20 flex flex-col gap-2 border-t border-hairline bg-canvas p-4 pb-[max(1rem,env(safe-area-inset-bottom))] lg:static lg:mt-auto lg:border-0 lg:bg-transparent lg:p-0 lg:pt-6">
            <button
              type="button"
              className="mk-btn-primary inline-flex h-12 w-full items-center justify-center gap-2 rounded-[12px] text-[15px] font-medium text-white transition-[filter,transform,opacity] duration-150 active:translate-y-px disabled:pointer-events-none disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-signal/60 focus-visible:ring-offset-2 focus-visible:ring-offset-canvas"
              disabled={joining}
              onClick={join}
            >
              {joining ? "Joining…" : "Join meeting"} <ArrowRight className="h-4 w-4" aria-hidden />
            </button>
            {!guest && (
              <button ref={copyRef} onClick={copyLink} className="flex h-11 items-center justify-center gap-2 rounded-[12px] border border-hairline text-[14px] font-medium text-content-2 transition-colors hover:border-hairline-strong hover:text-content">
                <Copy className="h-4 w-4" /> Copy invite link
              </button>
            )}
          </div>
        </section>
      </main>
    </StudioFrame>
  );
}
