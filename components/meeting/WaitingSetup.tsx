"use client";

import { StreamCall, StreamTheme, StreamVideoClient, type Call } from "@stream-io/video-react-sdk";
import { Settings2 } from "lucide-react";
import { useEffect, useState } from "react";

import { BackgroundEffect } from "@/components/studio/Background";
import { DeviceNotice, DevicePickers, DeviceStage, useDevices } from "@/components/studio/DeviceSetup";
import { useMeetingInfo } from "@/components/studio/MeetingContext";

import { releaseDevices } from "./releaseDevices";

/** How long the plain waiting screen is shown first: most people are let in before this. */
const AFTER_MS = 4000;

/**
 * Getting the camera and microphone ready while waiting to be let in.
 *
 * Nobody here has any access to the meeting, and this doesn't give any: the
 * devices belong to a stand-in call that exists only on this page. Its client
 * is never signed in, it isn't this meeting's call and it is never loaded or
 * joined, so nothing leaves the computer. It is used because Stream's own
 * device handling then works exactly as it will in the lobby, and it
 * remembers the devices chosen here.
 */
export default function WaitingSetup({ hostName, name }: { hostName: string; name: string }) {
  const [offered, setOffered] = useState(false);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setOffered(true), AFTER_MS);
    return () => clearTimeout(t);
  }, []);
  if (!offered) return null;
  return (
    <section aria-label="Camera and microphone" className="join-in mb-6">
      <p role="status" className="text-[14px] leading-relaxed text-content-2">
        You can get your camera and microphone ready while you wait for {hostName} to let you in.
      </p>
      {open ? (
        <LocalDevices name={name} />
      ) : (
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="mt-4 inline-flex h-12 w-full items-center justify-center gap-2 rounded-[12px] border border-hairline-strong px-6 text-[15px] font-medium text-content transition-[background-color,transform] duration-150 hover:bg-content/[0.05] active:translate-y-px focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/60 sm:w-auto"
        >
          <Settings2 className="h-4 w-4" aria-hidden /> Set up camera and microphone
        </button>
      )}
    </section>
  );
}

function LocalDevices({ name }: { name: string }) {
  const [call, setCall] = useState<Call>();
  useEffect(() => {
    // No user and no token: this client can't reach any call, this meeting's included.
    const local = new StreamVideoClient({ apiKey: process.env.NEXT_PUBLIC_STREAM_API_KEY ?? "", options: { clientEventsReportingEnabled: false } }).call("default", "device-setup");
    setCall(local);
    return () => {
      releaseDevices(local).then(() => local.leave().catch(() => {}));
    };
  }, []);
  if (!call) return null;
  return (
    <StreamCall call={call}>
      <StreamTheme className="syntra-call mt-4 !bg-transparent">
        <BackgroundEffect />
        <Setup name={name} />
      </StreamTheme>
    </StreamCall>
  );
}

function Setup({ name }: { name: string }) {
  const devices = useDevices();
  const { setup } = useMeetingInfo();
  const { start, cam, mic } = devices;
  useEffect(() => start(), [start]);

  // For the lobby to carry on with: off only if it was switched off here, not when it hasn't started or couldn't.
  useEffect(() => {
    setup.current = { camera: cam.status !== "disabled", microphone: mic.status !== "disabled" };
  }, [cam.status, mic.status, setup]);

  return (
    <>
      <DeviceStage devices={devices} name={name} className="aspect-[4/3] sm:aspect-video" />
      <p className="mt-2.5 text-[12.5px] leading-snug text-content-3">Only you can see and hear this. The bars at the top move when your microphone picks you up.</p>
      <DeviceNotice devices={devices} />
      <div className="mt-5 space-y-4">
        <DevicePickers testSpeaker />
      </div>
    </>
  );
}
