"use client";

import { DeviceSelectorAudioInput, DeviceSelectorAudioOutput, DeviceSelectorVideo, VideoPreview, useCall, useCallStateHooks } from "@stream-io/video-react-sdk";
import { Mic, MicOff, Video, VideoOff } from "lucide-react";
import { forwardRef, useCallback, useState, type ReactNode } from "react";

import { Avatar } from "@/components/ui/bits";
import { deviceIssue, deviceProblem } from "@/lib/device-problem";
import { cn } from "@/lib/utils";

import { BackgroundPicker } from "./Background";
import MicLevel from "./MicLevel";

/**
 * Camera and microphone before a call, shared by the waiting room and the
 * lobby. Everything here acts on the devices of the surrounding <StreamCall>
 * on this computer; nothing is sent anywhere until that call is joined.
 */
export function useDevices() {
  const call = useCall();
  const { useMicrophoneState, useCameraState } = useCallStateHooks();
  const mic = useMicrophoneState();
  const cam = useCameraState();
  const [errors, setErrors] = useState<{ camera?: unknown; microphone?: unknown }>({});

  const attempt = useCallback(async (which: "camera" | "microphone", act: () => Promise<unknown>) => {
    try {
      await act();
      setErrors((e) => ({ ...e, [which]: undefined }));
    } catch (error) {
      console.warn(`${which} unavailable`, error);
      setErrors((e) => ({ ...e, [which]: error }));
    }
  }, []);

  /** Turns on what is asked for. Again after a refusal, it asks the browser again. */
  const start = useCallback(
    (want: { camera: boolean; microphone: boolean } = { camera: true, microphone: true }) => {
      if (!call) return;
      attempt("camera", () => (want.camera ? call.camera.enable() : call.camera.disable()));
      attempt("microphone", () => (want.microphone ? call.microphone.enable() : call.microphone.disable()));
    },
    [call, attempt]
  );

  const micOff = mic.optionsAwareIsMute || !mic.hasBrowserPermission;
  const camOff = cam.optionsAwareIsMute || !cam.hasBrowserPermission;
  return {
    mic,
    cam,
    micOff,
    camOff,
    start,
    toggleMic: () => attempt("microphone", () => mic.microphone.toggle()),
    toggleCam: () => attempt("camera", () => cam.camera.toggle()),
    // An error only counts while the device is off: it may have come back since.
    problem: deviceProblem(deviceIssue(camOff && errors.camera, cam.hasBrowserPermission), deviceIssue(micOff && errors.microphone, mic.hasBrowserPermission)),
  };
}
export type Devices = ReturnType<typeof useDevices>;

function Unlit({ name, image, message }: { name: string; image?: string; message: string }) {
  return (
    <div className="flex size-full flex-col items-center justify-center gap-2 pb-[68px] pt-[52px] sm:gap-4 sm:p-0 bg-[radial-gradient(ellipse_at_50%_40%,rgb(var(--sy-sheet)),rgb(var(--sy-canvas))_70%)]">
      <span className="rounded-full p-1.5 ring-1 ring-white/10">
        <Avatar name={name} src={image} size={96} />
      </span>
      <p className="text-[13px] font-semibold text-content-3">{message}</p>
    </div>
  );
}

/** Your own camera, with your name, the microphone's level and the two switches. */
export const DeviceStage = forwardRef<HTMLDivElement, { devices: Devices; name: string; image?: string; className?: string; children?: ReactNode }>(function DeviceStage({ devices, name, image, className, children }, ref) {
  const { mic, cam, micOff, camOff, toggleMic, toggleCam } = devices;
  const key = "grid h-12 w-12 place-items-center rounded-full backdrop-blur transition-colors disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/80";
  return (
    <div ref={ref} className={cn("relative origin-center overflow-hidden rounded-[20px] bg-sheet ring-1 ring-inset ring-hairline", className)}>
      <VideoPreview
        className="!h-full !w-full [&_video]:!h-full [&_video]:!w-full [&_video]:object-cover"
        DisabledVideoPreview={() => <Unlit name={name} image={image} message="Camera is off" />}
        NoCameraPreview={() => <Unlit name={name} image={image} message="No camera found" />}
        StartingCameraPreview={() => <Unlit name={name} image={image} message="Starting camera…" />}
      />
      <div className="pointer-events-none absolute left-4 top-4 flex max-w-[60%] items-center gap-2 rounded-full bg-black/55 py-1.5 pl-1.5 pr-3 text-white backdrop-blur">
        <Avatar name={name} src={image} size={24} />
        <span className="truncate text-[12.5px] font-semibold">{name}</span>
      </div>
      <div className="pointer-events-none absolute right-4 top-4 flex h-9 items-center rounded-full bg-black/55 px-3 backdrop-blur">
        <MicLevel />
      </div>
      <div className="absolute inset-x-0 bottom-4 flex justify-center gap-2">
        <button type="button" onClick={toggleMic} disabled={!mic.hasBrowserPermission || mic.isTogglePending} className={cn(key, micOff ? "bg-danger text-white" : "bg-black/55 text-white hover:bg-black/70")} aria-label={micOff ? "Unmute microphone" : "Mute microphone"}>
          {micOff ? <MicOff className="h-5 w-5" /> : <Mic className="h-5 w-5" />}
        </button>
        <button type="button" onClick={toggleCam} disabled={!cam.hasBrowserPermission || cam.isTogglePending} className={cn(key, camOff ? "bg-danger text-white" : "bg-black/55 text-white hover:bg-black/70")} aria-label={camOff ? "Turn camera on" : "Turn camera off"}>
          {camOff ? <VideoOff className="h-5 w-5" /> : <Video className="h-5 w-5" />}
        </button>
        {children}
      </div>
    </div>
  );
});

/** Says what is wrong with the camera or microphone, and offers to try again. */
export function DeviceNotice({ devices }: { devices: Devices }) {
  if (!devices.problem) return null;
  return (
    <div role="alert" className="mt-3 flex flex-col gap-3 rounded-[14px] border border-warn/25 bg-warn/[0.08] px-4 py-3.5 sm:flex-row sm:items-center">
      <p className="flex-1 text-[13.5px] leading-relaxed text-content-2">
        <span className="font-medium text-warn">{devices.problem.title}</span> {devices.problem.body}
      </p>
      <button type="button" onClick={() => devices.start()} className="h-9 shrink-0 rounded-[10px] border border-hairline-strong px-3.5 text-[13px] font-medium text-content transition-colors hover:bg-content/[0.05]">
        Try again
      </button>
    </div>
  );
}

export function DevicePickers({ testSpeaker = false }: { testSpeaker?: boolean }) {
  return (
    <>
      <DeviceSelectorAudioInput visualType="dropdown" title="Microphone" />
      <DeviceSelectorVideo visualType="dropdown" title="Camera" />
      <DeviceSelectorAudioOutput visualType="dropdown" title="Speaker" speakerTestVisible={testSpeaker} />
      <BackgroundPicker />
    </>
  );
}
