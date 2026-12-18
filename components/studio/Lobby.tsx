"use client";

import { useUser } from "@clerk/nextjs";
import {
  DeviceSelectorAudioInput,
  DeviceSelectorAudioOutput,
  DeviceSelectorVideo,
  VideoPreview,
  useCall,
  useCallStateHooks,
} from "@stream-io/video-react-sdk";
import { ArrowLeft, ArrowRight, Copy, Mic, MicOff, Settings2, Video, VideoOff } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";

import { releaseDevices } from "@/components/meeting/releaseDevices";
import { Avatar, AvatarStack, Pill } from "@/components/ui/bits";
import { Button } from "@/components/ui/button";
import { useToast } from "@/hooks/use-toast";
import { dur, ease, gsap, prefersReducedMotion, pulse, useEntrance } from "@/lib/motion";
import { cn } from "@/lib/utils";

import { useMeetingInfo } from "./MeetingContext";
import MicLevel from "./MicLevel";
import { StudioFrame, StudioHeader } from "./StudioChrome";

function Unlit({ name, image, message }: { name: string; image?: string; message: string }) {
  return (
    <div className="flex size-full flex-col items-center justify-center gap-4 bg-[radial-gradient(ellipse_at_50%_40%,rgb(var(--sy-sheet)),rgb(var(--sy-canvas))_70%)]">
      <span className="rounded-full p-1.5 ring-1 ring-white/10">
        <Avatar name={name} src={image} size={96} />
      </span>
      <p className="text-[13px] font-semibold text-content-3">{message}</p>
    </div>
  );
}

/**
 * The lobby: your preview large on the left, the meeting and one button on
 * the right. Entering expands the preview to fill the screen before the
 * room takes over, so the transition reads as walking in.
 */
export default function Lobby({ onJoined, guest = false }: { onJoined: () => void; guest?: boolean }) {
  const call = useCall();
  const { user } = useUser();
  const { toast } = useToast();
  const { link } = useMeetingInfo();
  const [joining, setJoining] = useState(false);
  const [devices, setDevices] = useState(false);
  const joinedRef = useRef(false);
  const mirror = useRef<HTMLDivElement>(null);
  const side = useRef<HTMLDivElement>(null);
  const copyRef = useRef<HTMLButtonElement>(null);
  const scope = useEntrance<HTMLDivElement>([]);

  if (!call) throw new Error("Lobby must be rendered inside <StreamCall>");

  const { useMicrophoneState, useCameraState, useCallCustomData, useCallSession, useCallCreatedBy } = useCallStateHooks();
  const mic = useMicrophoneState();
  const cam = useCameraState();
  const custom = useCallCustomData();
  const session = useCallSession();
  const createdBy = useCallCreatedBy();

  useEffect(() => {
    call.camera.enable().catch(() => {});
    call.microphone.enable().catch(() => {});
    // Leaving the lobby without joining must turn the camera and mic back off.
    return () => {
      if (!joinedRef.current) releaseDevices(call);
    };
  }, [call]);

  useEffect(() => {
    if (!mirror.current || prefersReducedMotion()) return;
    // fromTo, not from: Strict Mode runs this twice, and a second from() would capture the hidden state as its end.
    gsap.fromTo(mirror.current, { scale: 0.96, autoAlpha: 0 }, { scale: 1, autoAlpha: 1, duration: dur.lg, ease: ease.enter });
  }, []);

  const name = user?.fullName || user?.username || "You";
  const title = (custom?.description as string | undefined) || "Meeting";
  const micOff = mic.optionsAwareIsMute || !mic.hasBrowserPermission;
  const camOff = cam.optionsAwareIsMute || !cam.hasBrowserPermission;
  const blocked = !mic.hasBrowserPermission || !cam.hasBrowserPermission;
  const inside = (session?.participants ?? []).filter((p) => p.user.id !== call.currentUserId);
  const hostName = createdBy?.name || createdBy?.id;

  const join = async () => {
    setJoining(true);
    try {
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
    <StudioFrame>
      <StudioHeader
        label="Ready to join?"
        homeHref={guest ? "/" : "/dashboard"}
        right={
          <Link href={guest ? "/" : "/dashboard"} className="hidden h-9 items-center gap-1.5 rounded-full px-3.5 text-[12.5px] font-semibold text-content-2 ring-1 ring-inset ring-hairline hover:text-content sm:inline-flex">
            <ArrowLeft className="h-3.5 w-3.5" /> Back to Syntra
          </Link>
        }
      />

      <main ref={scope} className="relative mx-auto grid w-full max-w-[1400px] flex-1 content-center gap-4 px-4 pb-32 pt-2 sm:px-8 lg:grid-cols-[minmax(0,1fr)_400px] lg:pb-10">
        <section aria-label="Camera preview" className="min-w-0">
          <div ref={mirror} className="relative aspect-[4/5] origin-center overflow-hidden rounded-[26px] bg-sheet ring-1 ring-inset ring-hairline sm:aspect-video">
            <VideoPreview
              className="!h-full !w-full [&_video]:!h-full [&_video]:!w-full [&_video]:object-cover"
              DisabledVideoPreview={() => <Unlit name={name} image={user?.imageUrl} message="Camera is off" />}
              NoCameraPreview={() => <Unlit name={name} image={user?.imageUrl} message="No camera found" />}
              StartingCameraPreview={() => <Unlit name={name} image={user?.imageUrl} message="Starting camera…" />}
            />
            <div className="pointer-events-none absolute left-4 top-4 flex items-center gap-2 rounded-full bg-black/55 py-1.5 pl-1.5 pr-3 text-white backdrop-blur">
              <Avatar name={name} src={user?.imageUrl} size={24} />
              <span className="text-[12.5px] font-semibold">{name}</span>
            </div>
            <div className="pointer-events-none absolute right-4 top-4 flex h-9 items-center rounded-full bg-black/55 px-3 backdrop-blur">
              <MicLevel />
            </div>
            <div className="absolute inset-x-0 bottom-4 flex justify-center gap-2">
              <button
                onClick={() => mic.microphone.toggle()}
                disabled={!mic.hasBrowserPermission || mic.isTogglePending}
                className={cn("grid h-12 w-12 place-items-center rounded-full backdrop-blur transition-colors disabled:opacity-40", micOff ? "bg-danger text-white" : "bg-black/55 text-white hover:bg-black/70")}
                aria-label={micOff ? "Unmute microphone" : "Mute microphone"}
              >
                {micOff ? <MicOff className="h-5 w-5" /> : <Mic className="h-5 w-5" />}
              </button>
              <button
                onClick={() => cam.camera.toggle()}
                disabled={!cam.hasBrowserPermission || cam.isTogglePending}
                className={cn("grid h-12 w-12 place-items-center rounded-full backdrop-blur transition-colors disabled:opacity-40", camOff ? "bg-danger text-white" : "bg-black/55 text-white hover:bg-black/70")}
                aria-label={camOff ? "Turn camera on" : "Turn camera off"}
              >
                {camOff ? <VideoOff className="h-5 w-5" /> : <Video className="h-5 w-5" />}
              </button>
              <button onClick={() => setDevices((v) => !v)} className="grid h-12 w-12 place-items-center rounded-full bg-black/55 text-white backdrop-blur lg:hidden" aria-label="Audio and video settings" aria-pressed={devices}>
                <Settings2 className="h-5 w-5" />
              </button>
            </div>
          </div>
          {blocked && (
            <p role="alert" className="mt-3 rounded-2xl bg-warn/15 px-4 py-3 text-[12.5px] font-semibold text-warn">
              Your browser is blocking the camera or microphone. Allow access from the icon in the address bar to be seen and heard.
            </p>
          )}
        </section>

        <section ref={side} className="flex min-w-0 flex-col rounded-[26px] bg-sheet p-6 ring-1 ring-inset ring-hairline">
          <div data-enter className="flex items-center justify-between">
            <Pill tone="signal">{hostName ? `Hosted by ${hostName}` : "Meeting"}</Pill>
          </div>
          <h1 data-enter className="mt-4 text-[26px] font-bold leading-tight tracking-head text-content">
            {title}
          </h1>
          <div data-enter className="mt-4 flex items-center gap-3 rounded-2xl bg-sunken p-3 ring-1 ring-inset ring-hairline">
            {inside.length > 0 ? (
              <>
                <AvatarStack people={inside.map((p) => ({ name: p.user.name || p.user.id, image: p.user.image }))} max={4} size={30} />
                <span className="text-[13px] text-content-2">{inside.length === 1 ? `${inside[0].user.name || "Someone"} is in the meeting` : `${inside.length} people are in the meeting`}</span>
              </>
            ) : (
              <span className="text-[13px] text-content-2">No one else is here yet. You&apos;ll be first.</span>
            )}
          </div>

          <div data-enter className={cn("mt-5 space-y-4 lg:block", devices ? "block" : "hidden")}>
            <DeviceSelectorAudioInput visualType="dropdown" title="Microphone" />
            <DeviceSelectorVideo visualType="dropdown" title="Camera" />
            <DeviceSelectorAudioOutput visualType="dropdown" title="Speaker" speakerTestVisible={false} />
          </div>

          <div data-enter className="fixed inset-x-0 bottom-0 z-20 flex flex-col gap-2 border-t border-hairline bg-canvas p-4 pb-[max(1rem,env(safe-area-inset-bottom))] lg:static lg:mt-auto lg:border-0 lg:bg-transparent lg:p-0 lg:pt-6">
            <Button size="xl" className="w-full" disabled={joining} onClick={join}>
              {joining ? "Joining…" : "Join meeting"} <ArrowRight />
            </Button>
            {!guest && (
              <button ref={copyRef} onClick={copyLink} className="flex h-11 items-center justify-center gap-2 rounded-full text-[13px] font-semibold text-content-2 ring-1 ring-inset ring-hairline transition-colors hover:text-content">
                <Copy className="h-4 w-4" /> Copy invite link
              </button>
            )}
          </div>
        </section>
      </main>
    </StudioFrame>
  );
}
