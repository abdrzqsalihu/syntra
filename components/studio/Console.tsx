"use client";

import {
  DeviceSelectorAudioInput,
  DeviceSelectorAudioOutput,
  DeviceSelectorVideo,
  OwnCapability,
  Restricted,
  SpeakingWhileMutedNotification,
  StreamTheme,
  defaultEmojiReactionMap,
  defaultReactions,
  useCall,
  useCallStateHooks,
} from "@stream-io/video-react-sdk";
import {
  Circle,
  Copy,
  LogOut,
  MessageSquare,
  Mic,
  MicOff,
  MonitorUp,
  NotebookPen,
  PhoneOff,
  Settings2,
  Smile,
  Square,
  Video,
  VideoOff,
  XCircle,
} from "lucide-react";
import { useEffect, useState } from "react";

import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Hint } from "@/components/ui/tooltip";
import { useToast } from "@/hooks/use-toast";

import { BackgroundPicker } from "./Background";
import { useMeetingInfo } from "./MeetingContext";
import { LAYOUTS, LayoutPreview, type LayoutId } from "./Layouts";
import { ConsoleKey } from "./StudioChrome";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { cn } from "@/lib/utils";

export type CallLayoutType = LayoutId;
export type PanelTab = "people" | "chat" | "notes";

/* ———————————————————————————— keys ———————————————————————————— */

export function MicKey({ compact }: { compact?: boolean }) {
  const { useMicrophoneState } = useCallStateHooks();
  const { microphone, optionsAwareIsMute, hasBrowserPermission, isTogglePending } = useMicrophoneState();
  const muted = optionsAwareIsMute || !hasBrowserPermission;
  return (
    <Restricted requiredGrants={[OwnCapability.SEND_AUDIO]}>
      <SpeakingWhileMutedNotification>
        <Hint label={!hasBrowserPermission ? "Microphone blocked by the browser" : muted ? "Unmute" : "Mute"} keys="⌘D">
          <ConsoleKey
            compact={compact}
            legend={muted ? "Unmute" : "Mic"}
            label={muted ? "Unmute" : "Mute"}
            tone={muted ? "off" : "idle"}
            pressed={!muted}
            disabled={!hasBrowserPermission || isTogglePending}
            onClick={() => microphone.toggle()}
          >
            {muted ? <MicOff /> : <Mic />}
          </ConsoleKey>
        </Hint>
      </SpeakingWhileMutedNotification>
    </Restricted>
  );
}

export function CamKey({ compact }: { compact?: boolean }) {
  const { useCameraState } = useCallStateHooks();
  const { camera, optionsAwareIsMute, hasBrowserPermission, isTogglePending } = useCameraState();
  const off = optionsAwareIsMute || !hasBrowserPermission;
  return (
    <Restricted requiredGrants={[OwnCapability.SEND_VIDEO]}>
      <Hint label={!hasBrowserPermission ? "Camera blocked by the browser" : off ? "Camera on" : "Camera off"} keys="⌘E">
        <ConsoleKey
          compact={compact}
          legend={off ? "Cam off" : "Camera"}
          label={off ? "Turn camera on" : "Turn camera off"}
          tone={off ? "off" : "idle"}
          pressed={!off}
          disabled={!hasBrowserPermission || isTogglePending}
          onClick={() => camera.toggle()}
        >
          {off ? <VideoOff /> : <Video />}
        </ConsoleKey>
      </Hint>
    </Restricted>
  );
}

export function ReactKey({ compact }: { compact?: boolean }) {
  const call = useCall();
  return (
    <Restricted requiredGrants={[OwnCapability.CREATE_REACTION]}>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <ConsoleKey compact={compact} legend="React" label="Reactions">
            <Smile />
          </ConsoleKey>
        </DropdownMenuTrigger>
        <DropdownMenuContent side="top" align="center" className="surface-studio flex min-w-0 gap-0.5 p-1">
          {defaultReactions.map((r) => (
            <DropdownMenuItem
              key={r.emoji_code}
              aria-label={(r.emoji_code ?? "").replace(/:/g, "")}
              onSelect={() => call?.sendReaction(r)}
              className="h-10 w-10 justify-center p-0 text-[22px] transition-transform focus:scale-110"
            >
              {r.emoji_code && defaultEmojiReactionMap[r.emoji_code]}
            </DropdownMenuItem>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>
    </Restricted>
  );
}

export function useScreenShare() {
  const { useHasOngoingScreenShare, useScreenShareState, useCallSettings } = useCallStateHooks();
  const someoneSharing = useHasOngoingScreenShare();
  const settings = useCallSettings();
  const { screenShare, optionsAwareIsMute, isTogglePending } = useScreenShareState();
  const [supported, setSupported] = useState(false);
  useEffect(() => setSupported(!!navigator.mediaDevices?.getDisplayMedia), []);
  const sharing = !optionsAwareIsMute;
  const disabled = (!sharing && (someoneSharing || settings?.screensharing.enabled === false)) || isTogglePending;
  return { supported, sharing, disabled, toggle: () => screenShare.toggle() };
}

export function ShareKey() {
  const { supported, sharing, disabled, toggle } = useScreenShare();
  if (!supported) return null;
  return (
    <Restricted requiredGrants={[OwnCapability.SCREENSHARE]}>
      <Hint label={sharing ? "Stop presenting" : "Present your screen"}>
        <ConsoleKey legend={sharing ? "Stop" : "Share"} label={sharing ? "Stop sharing" : "Share screen"} tone={sharing ? "on" : "idle"} pressed={sharing} disabled={disabled} onClick={toggle}>
          <MonitorUp />
        </ConsoleKey>
      </Hint>
    </Restricted>
  );
}

/**
 * Recording starts and stops through the server, which checks the role and
 * the plan's allowance; nobody can do either straight through Stream. The
 * control stays busy until Stream reports the change.
 */
function useRecordingControl() {
  const { useIsCallRecordingInProgress } = useCallStateHooks();
  const isCallRecordingInProgress = useIsCallRecordingInProgress();
  const { canModerate } = useMeetingRole();
  const { meetingId, moderation } = useMeetingInfo();
  const { toast } = useToast();
  const [busy, setBusy] = useState(false);
  useEffect(() => setBusy(false), [isCallRecordingInProgress]);
  useEffect(() => {
    if (!busy) return;
    const t = setTimeout(() => setBusy(false), 15_000);
    return () => clearTimeout(t);
  }, [busy]);
  const start = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const r = await moderation.startRecording(meetingId);
      if (!r.ok) {
        setBusy(false);
        toast({ title: "Couldn't start recording", description: r.message, variant: "destructive" });
      } else toast({ title: "Recording started", description: "Everyone in the call can see it's on. Make sure they're happy to be recorded." });
    } catch {
      setBusy(false);
      toast({ title: "Couldn't start recording", description: "Try again in a moment.", variant: "destructive" });
    }
  };
  const stop = async () => {
    if (busy) return;
    setBusy(true);
    const r = await moderation.stopRecording(meetingId).catch(() => ({ ok: false as const, message: "Try again in a moment." }));
    if (r.ok) return;
    setBusy(false);
    toast({ title: "Couldn't stop recording", description: r.message, variant: "destructive" });
  };
  return { start, stop, canRecord: canModerate, isAwaitingResponse: busy, isCallRecordingInProgress };
}

export function RecordKey({ onStopRequest }: { onStopRequest: () => void }) {
  const { start, canRecord, isAwaitingResponse, isCallRecordingInProgress } = useRecordingControl();
  if (!canRecord) return null;
  return (
    <Hint label={isAwaitingResponse ? "One moment…" : isCallRecordingInProgress ? "Stop recording" : "Record this meeting"}>
      <ConsoleKey
        legend={isCallRecordingInProgress ? "Stop" : "Record"}
        label={isCallRecordingInProgress ? "Stop recording" : "Start recording"}
        tone={isCallRecordingInProgress ? "live" : "idle"}
        pressed={isCallRecordingInProgress}
        disabled={isAwaitingResponse}
        onClick={() => (isCallRecordingInProgress ? onStopRequest() : start())}
      >
        {isCallRecordingInProgress ? <Square className="!h-3.5 !w-3.5" fill="currentColor" /> : <Circle />}
      </ConsoleKey>
    </Hint>
  );
}

/** Copies the short public link (/meeting/abc-defg-hij), never the internal call id. */
export function useCopyInvite() {
  const { link } = useMeetingInfo();
  const { toast } = useToast();
  return async () => {
    await navigator.clipboard.writeText(link);
    toast({ title: "Invite link copied", description: link.replace(/^https?:\/\//, "") });
  };
}

export function useIsHost() {
  const { useLocalParticipant, useCallCreatedBy } = useCallStateHooks();
  const me = useLocalParticipant();
  const createdBy = useCallCreatedBy();
  return !!me && !!createdBy && me.userId === createdBy.id;
}

/**
 * The viewer's meeting role, live from Stream membership: the host (who
 * created the call) or a meeting admin (call member role "cohost"). Updates
 * in real time when the host appoints or revokes admins.
 */
export function useMeetingRole() {
  const { useLocalParticipant, useCallCreatedBy, useCallMembers } = useCallStateHooks();
  const me = useLocalParticipant();
  const createdBy = useCallCreatedBy();
  const members = useCallMembers();
  const myId = me?.userId;
  const isHost = !!myId && createdBy?.id === myId;
  const isCohost = !!myId && (members ?? []).some((m) => m.user_id === myId && m.role === "cohost");
  return { isHost, isCohost, canModerate: isHost || isCohost, hostId: createdBy?.id ?? null };
}

export function LeaveKey({ isPersonal, onLeave, onEnd, compact }: { isPersonal: boolean; onLeave: () => void; onEnd: () => void; compact?: boolean }) {
  const isHost = useIsHost();
  if (!isHost || isPersonal) {
    return (
      <Hint label="Leave the room">
        <ConsoleKey compact={compact} legend="Leave" label="Leave meeting" tone="danger" onClick={onLeave}>
          <PhoneOff />
        </ConsoleKey>
      </Hint>
    );
  }
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <ConsoleKey compact={compact} legend="Leave" label="Leave or end the meeting" tone="danger">
          <PhoneOff />
        </ConsoleKey>
      </DropdownMenuTrigger>
      <DropdownMenuContent side="top" align="end" className="surface-studio w-60">
        <DropdownMenuItem onSelect={onLeave} className="h-auto items-start py-2">
          <LogOut className="mt-0.5" />
          <span className="flex flex-col">
            <span>Leave</span>
            <span className="text-[12px] text-content-3">The meeting carries on without you</span>
          </span>
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem tone="danger" onSelect={onEnd} className="h-auto items-start py-2">
          <XCircle className="mt-0.5" />
          <span className="flex flex-col">
            <span>End for everyone</span>
            <span className="text-[12px] opacity-70">Closes the room and files the record</span>
          </span>
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** The layout grid: a mini diagram, a name and a one-line hint for each composition. */
export function LayoutPicker({ layout, onPick }: { layout: LayoutId; onPick: (l: LayoutId) => void }) {
  const { useHasOngoingScreenShare } = useCallStateHooks();
  const presenting = useHasOngoingScreenShare();
  return (
    <>
    {presenting && <p className="mb-2.5 px-1 text-[12px] text-content-3">Someone is presenting. What you pick now lasts until they stop, then your usual layout comes back.</p>}
    <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
      {LAYOUTS.map((l) => {
        const on = l.id === layout;
        return (
          <button
            key={l.id}
            onClick={() => onPick(l.id)}
            aria-pressed={on}
            className={cn(
              "group flex flex-col gap-2 rounded-2xl p-2.5 text-left ring-1 ring-inset transition-colors",
              on ? "bg-brand/12 ring-brand" : "bg-sunken ring-hairline hover:ring-hairline-strong"
            )}
          >
            <span className="block overflow-hidden rounded-lg bg-canvas p-1.5 ring-1 ring-inset ring-hairline">
              <LayoutPreview id={l.id} className="w-full" />
            </span>
            <span>
              <span className={cn("block text-[12.5px] font-bold", on ? "text-content" : "text-content-2 group-hover:text-content")}>{l.name}</span>
              <span className="block text-[11px] leading-tight text-content-3">{l.hint}</span>
            </span>
          </button>
        );
      })}
    </div>
    </>
  );
}

export function LayoutKey({ layout, onLayout }: { layout: LayoutId; onLayout: (l: LayoutId) => void }) {
  const [open, setOpen] = useState(false);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <ConsoleKey legend="Layout" label="Change layout" tone={open ? "on" : "idle"}>
          <LayoutPreview id={layout} className="!h-[18px] !w-[26px] [&_.fill-brand]:fill-current [&_rect]:fill-current" />
        </ConsoleKey>
      </PopoverTrigger>
      <PopoverContent side="top" align="start" className="surface-studio w-[560px] max-w-[calc(100vw-1.5rem)] p-3">
        <div className="mb-3 flex items-baseline justify-between px-1">
          <p className="text-[14px] font-bold text-content">Layout</p>
          <p className="text-[11.5px] text-content-3">Double-click any tile to pin it as the focus</p>
        </div>
        <LayoutPicker
          layout={layout}
          onPick={(l) => {
            onLayout(l);
            setOpen(false);
          }}
        />
      </PopoverContent>
    </Popover>
  );
}

export function DevicesSheet({ open, onOpenChange, side }: { open: boolean; onOpenChange: (o: boolean) => void; side: "right" | "bottom" }) {
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side={side} className="surface-studio overflow-y-auto">
        <SheetHeader>
          <SheetTitle>Devices</SheetTitle>
        </SheetHeader>
        {/* Sheets portal outside the call theme, so it is re-applied here. */}
        <StreamTheme className="syntra-call space-y-6 !bg-transparent px-6 pb-8">
          <DeviceSelectorAudioInput visualType="dropdown" title="Microphone" />
          <DeviceSelectorVideo visualType="dropdown" title="Camera" />
          <DeviceSelectorAudioOutput visualType="dropdown" title="Speaker" />
          <BackgroundPicker />
        </StreamTheme>
      </SheetContent>
    </Sheet>
  );
}

export function StopRecordingDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const { stop, isAwaitingResponse } = useRecordingControl();
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="surface-studio">
        <DialogHeader>
          <DialogTitle>Stop recording?</DialogTitle>
          <DialogDescription>The take will be developed and filed with the meeting&apos;s record a minute or two after it stops.</DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            Keep rolling
          </Button>
          <Button
            variant="danger-solid"
            disabled={isAwaitingResponse}
            onClick={() => {
              stop();
              onOpenChange(false);
            }}
          >
            Stop recording
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Phones: everything beyond the essentials, laid out as a grid of labelled keys. */
export function MoreSheet({
  open,
  onOpenChange,
  layout,
  onLayout,
  onDevices,
  onStopRecording,
  onPanel,
  showNotes,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  layout: CallLayoutType;
  onLayout: (l: CallLayoutType) => void;
  onDevices: () => void;
  onStopRecording: () => void;
  onPanel: (tab: PanelTab) => void;
  showNotes: boolean;
}) {
  const share = useScreenShare();
  const copy = useCopyInvite();
  const { start, canRecord, isAwaitingResponse, isCallRecordingInProgress } = useRecordingControl();
  const close = () => onOpenChange(false);
  const tile =
    "flex h-[84px] flex-col items-center justify-center gap-2 rounded-2xl bg-tile ring-1 ring-inset ring-hairline text-[12px] text-content transition-colors active:scale-[0.98] disabled:opacity-35 [&_svg]:h-5 [&_svg]:w-5";

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="bottom" className="surface-studio px-4 pb-6 pt-5">
        <SheetTitle className="sr-only">More</SheetTitle>
        <p className="mb-3 text-[12px] font-semibold text-content-3">Controls</p>
        <div className="grid grid-cols-3 gap-2">
          {share.supported && (
            <Restricted requiredGrants={[OwnCapability.SCREENSHARE]}>
              <button className={tile} disabled={share.disabled} onClick={() => (share.toggle(), close())}>
                <MonitorUp />
                {share.sharing ? "Stop sharing" : "Share screen"}
              </button>
            </Restricted>
          )}
          {canRecord && (
            <button
              className={tile + (isCallRecordingInProgress ? " text-danger" : "")}
              disabled={isAwaitingResponse}
              onClick={() => {
                close();
                if (isCallRecordingInProgress) onStopRecording();
                else start();
              }}
            >
              {isCallRecordingInProgress ? <Square fill="currentColor" /> : <Circle />}
              {isCallRecordingInProgress ? "Stop recording" : "Record"}
            </button>
          )}
          <button className={tile} onClick={() => (copy(), close())}>
            <Copy />
            Copy invite
          </button>
          <button className={tile} onClick={() => (close(), onPanel("chat"))}>
            <MessageSquare />
            Chat
          </button>
          {showNotes && (
            <button className={tile} onClick={() => (close(), onPanel("notes"))}>
              <NotebookPen />
              Notes
            </button>
          )}
          <button className={tile} onClick={() => (close(), onDevices())}>
            <Settings2 />
            Devices
          </button>
        </div>
        <p className="mb-3 mt-6 text-[12px] font-semibold text-content-3">Layout</p>
        <LayoutPicker layout={layout} onPick={(l) => (onLayout(l), close())} />
      </SheetContent>
    </Sheet>
  );
}
