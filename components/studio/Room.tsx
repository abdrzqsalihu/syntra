"use client";

import { CallingState, ParticipantsAudio, useCall, useCallStateHooks } from "@stream-io/video-react-sdk";
import { Copy, LogOut, MessageSquare, MoreHorizontal, NotebookPen, PanelRightClose, PanelRightOpen, Settings2, UserPlus, Users } from "lucide-react";
import { useCallback, useEffect, useLayoutEffect, useReducer, useRef, useState } from "react";

import { getGuestAccess } from "@/actions/guest.actions";
import { getMeetingAccess } from "@/actions/meeting.actions";
import { BrandTile, DotMark } from "@/components/brand/DotMark";
import Loader from "@/components/Loader";
import { releaseDevices } from "@/components/meeting/releaseDevices";
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";
import { Hint } from "@/components/ui/tooltip";
import { useMediaQuery } from "@/hooks/useMediaQuery";
import { useToast } from "@/hooks/use-toast";
import { layoutReducer, shownLayout } from "@/lib/call-layout";
import { timecode } from "@/lib/format";
import { dur, ease, gsap, prefersReducedMotion } from "@/lib/motion";
import { useNow } from "@/lib/useNow";

import {
  CamKey,
  DevicesSheet,
  LayoutKey,
  LeaveKey,
  MicKey,
  MoreSheet,
  ReactKey,
  RecordKey,
  ShareKey,
  StopRecordingDialog,
  useCopyInvite,
  type CallLayoutType,
  type PanelTab,
} from "./Console";
import { AdmissionsProvider, useAdmissions } from "./Admissions";
import EndScreen from "./EndScreen";
import { useMeetingInfo } from "./MeetingContext";
import KnockBanner from "./KnockBanner";
import { ConsoleKey } from "./StudioChrome";
import { ChatProvider, useChat } from "./ChatState";
import CallLayout, { LAYOUT_KEY, LAYOUTS, type LayoutId } from "./Layouts";
import MessageToasts from "./MessageToasts";
import StudioPanel from "./StudioPanel";
import { useTimeLimits } from "./useTimeLimits";

const PANEL_W = 380;

/** Someone is waiting: always in the header until they're answered, and opens the list. */
function WaitingPill({ onOpen }: { onOpen: () => void }) {
  const n = useAdmissions().knocks.filter((k) => k.kind === "waiting").length;
  if (!n) return null;
  return (
    <button onClick={onOpen} aria-label={`${n} waiting to join. Review`} className="flex h-9 shrink-0 items-center gap-2 rounded-full bg-brand/20 px-3 text-[12.5px] font-bold text-content ring-1 ring-inset ring-brand/40 transition-colors hover:bg-brand/30">
      <UserPlus className="h-4 w-4" /> {n} <span className="hidden sm:inline">waiting</span>
    </button>
  );
}

/** Presentation while someone shares their screen, your own layout otherwise (lib/call-layout.ts). */
function useCallLayout() {
  const { useHasOngoingScreenShare, useCallCallingState } = useCallStateHooks();
  const presenting = useHasOngoingScreenShare();
  const joined = useCallCallingState() === CallingState.JOINED;
  const [state, dispatch] = useReducer(layoutReducer, presenting, (sharing) => {
    let chosen: LayoutId = "gallery"; // nobody dominates the stage unless you choose a layout that does
    try {
      const v = localStorage.getItem(LAYOUT_KEY) as LayoutId | null;
      if (v && LAYOUTS.some((l) => l.id === v)) chosen = v;
    } catch {}
    return { chosen, override: null, sharing };
  });

  useLayoutEffect(() => {
    if (presenting) return dispatch({ type: "sharing", on: true });
    // While reconnecting, Stream briefly lists nobody: that isn't the end of
    // the presentation. Nor is the moment between two presenters.
    if (!joined) return;
    const t = setTimeout(() => dispatch({ type: "sharing", on: false }), 1200);
    return () => clearTimeout(t);
  }, [presenting, joined]);

  useEffect(() => {
    try {
      localStorage.setItem(LAYOUT_KEY, state.chosen);
    } catch {}
  }, [state.chosen]);

  return [shownLayout(state), (layout: CallLayoutType) => dispatch({ type: "pick", layout })] as const;
}

/**
 * The room: a header with the meeting and its link, the stage as the hero,
 * a grouped control bar underneath, and a right column with people, chat
 * and notes that folds away when you want the stage to yourself.
 */
export default function Room(props: { guest?: boolean }) {
  // Chat state lives above the room so the panel, badges and toasts share one source.
  return (
    <ChatProvider>
      <RoomInner {...props} />
    </ChatProvider>
  );
}

function RoomInner({ guest = false }: { guest?: boolean }) {
  const call = useCall();
  const { toast } = useToast();
  const { isPersonal, link } = useMeetingInfo();
  const isDesktop = useMediaQuery("(min-width: 1024px)");
  const now = useNow(1000);
  const copyInvite = useCopyInvite();

  const [layout, setLayout] = useCallLayout();
  const { unread } = useChat();
  const [panel, setPanel] = useState<PanelTab | null>(null);
  const [panelOpenDesktop, setPanelOpenDesktop] = useState(true);
  const [moreOpen, setMoreOpen] = useState(false);
  const [devicesOpen, setDevicesOpen] = useState(false);
  const [confirmStop, setConfirmStop] = useState(false);
  const [endedForAll, setEndedForAll] = useState(false);
  const [removed, setRemoved] = useState(false);
  const choseToLeave = useRef(false);
  const [ticker, setTicker] = useState<{ id: number; text: string } | null>(null);

  const { useCallCallingState, useCallCustomData, useIsCallRecordingInProgress, useParticipantCount, useParticipants, useRemoteParticipants, useCallSession, useCallEndedAt } = useCallStateHooks();
  const remoteParticipants = useRemoteParticipants();
  const callingState = useCallCallingState();
  const custom = useCallCustomData();
  const isRecording = useIsCallRecordingInProgress();
  const participantCount = useParticipantCount();
  const participants = useParticipants();
  const session = useCallSession();
  const endedAt = useCallEndedAt();
  const timeNotice = useTimeLimits(isRecording);

  const aside = useRef<HTMLElement>(null);
  const tally = useRef<HTMLSpanElement>(null);
  const tickerEl = useRef<HTMLSpanElement>(null);
  const alone = useRef<HTMLDivElement>(null);
  const joinedAt = useRef<number>(Date.now());
  const recStart = useRef<number | null>(null);
  const known = useRef<Map<string, string> | null>(null);
  const [tab, setTab] = useState<PanelTab>("people");

  /* ——— leaving ——— */
  // If the page is left any other way (back button, closing the route), leave the call and free the devices.
  // The timer keeps React StrictMode's simulated unmount from leaving the call in development.
  const leaveTimer = useRef<ReturnType<typeof setTimeout>>();
  useEffect(() => {
    if (!call) return;
    clearTimeout(leaveTimer.current);
    return () => {
      leaveTimer.current = setTimeout(async () => {
        await call.leave().catch(() => {});
        await releaseDevices(call);
      }, 0);
    };
  }, [call]);

  const hasLeft = callingState === CallingState.LEFT;
  useEffect(() => {
    if (hasLeft && call) releaseDevices(call);
  }, [hasLeft, call]);

  // To someone who was removed, Stream reports a lost connection or an ended call, so the reason comes from our own record.
  useEffect(() => {
    if (!hasLeft || !call || choseToLeave.current) return;
    let current = true;
    (guest ? getGuestAccess : getMeetingAccess)(call.id)
      .then((access) => current && setRemoved(access.status === "denied" && !!access.removed))
      .catch(() => {});
    return () => {
      current = false;
    };
  }, [hasLeft, call, guest]);

  const leave = useCallback(async () => {
    if (!call) return;
    choseToLeave.current = true;
    await call.leave().catch((e) => console.error(e));
    await releaseDevices(call);
  }, [call]);

  const endForAll = useCallback(async () => {
    if (!call) return;
    try {
      await call.endCall();
      choseToLeave.current = true;
      setEndedForAll(true);
      await call.leave().catch(() => {});
      await releaseDevices(call);
    } catch (e) {
      console.error(e);
      toast({ title: "Couldn't end the meeting", description: "Try again in a moment.", variant: "destructive" });
    }
  }, [call, toast]);

  /* ——— the side column ——— */
  useLayoutEffect(() => {
    if (!aside.current || !isDesktop) return;
    const d = prefersReducedMotion() ? 0 : dur.md;
    gsap.to(aside.current, { width: panelOpenDesktop ? PANEL_W : 0, marginLeft: panelOpenDesktop ? 12 : 0, autoAlpha: panelOpenDesktop ? 1 : 0, duration: d, ease: ease.move });
  }, [panelOpenDesktop, isDesktop]);

  const openTab = (t: PanelTab) => {
    if (isDesktop) {
      if (panelOpenDesktop && tab === t) setPanelOpenDesktop(false);
      else {
        setTab(t);
        setPanelOpenDesktop(true);
      }
    } else setPanel((p) => (p === t ? null : t));
  };

  /* ——— recording tally ——— */
  useEffect(() => {
    if (isRecording && recStart.current === null) recStart.current = Date.now();
    if (!isRecording) recStart.current = null;
    if (isRecording && tally.current && !prefersReducedMotion()) gsap.fromTo(tally.current, { scale: 0.9, autoAlpha: 0 }, { scale: 1, autoAlpha: 1, duration: dur.md, ease: ease.spring });
  }, [isRecording]);

  /* ——— arrivals and departures ——— */
  useEffect(() => {
    const current = new Map(participants.filter((p) => !p.isLocalParticipant).map((p) => [p.sessionId, p.name || p.userId]));
    if (known.current) {
      const came = [...current].filter(([id]) => !known.current!.has(id)).map(([, n]) => n);
      const went = [...known.current].filter(([id]) => !current.has(id)).map(([, n]) => n);
      const text = came.length ? `${came[0]}${came.length > 1 ? ` +${came.length - 1}` : ""} joined` : went.length ? `${went[0]} left` : null;
      if (text) setTicker({ id: Date.now(), text });
    }
    known.current = current;
  }, [participants]);

  useLayoutEffect(() => {
    if (!ticker || !tickerEl.current) return;
    const el = tickerEl.current;
    const tl = gsap.timeline();
    if (prefersReducedMotion()) tl.set(el, { autoAlpha: 1 }).to(el, { autoAlpha: 0, delay: 4 });
    else tl.fromTo(el, { y: 10, autoAlpha: 0 }, { y: 0, autoAlpha: 1, duration: dur.md, ease: ease.enter }).to(el, { y: -6, autoAlpha: 0, duration: dur.sm, ease: ease.exit, delay: 3.4 });
    return () => {
      tl.kill();
    };
  }, [ticker]);

  useLayoutEffect(() => {
    if (!alone.current || prefersReducedMotion()) return;
    gsap.fromTo(alone.current, { y: 14, autoAlpha: 0 }, { y: 0, autoAlpha: 1, duration: dur.lg, ease: ease.enter, delay: 0.4 });
  }, [participantCount <= 1]); // eslint-disable-line react-hooks/exhaustive-deps

  /* ——— keyboard ——— */
  useEffect(() => {
    if (!call) return;
    const onKey = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey)) return;
      const k = e.key.toLowerCase();
      if (k === "d") {
        e.preventDefault();
        call.microphone.toggle().catch(() => {});
      } else if (k === "e") {
        e.preventDefault();
        call.camera.toggle().catch(() => {});
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [call]);

  const title = (custom?.description as string | undefined) || (isPersonal ? "Your room" : "Meeting");

  if (hasLeft) {
    return <EndScreen meetingId={call?.id ?? ""} title={title} ended={!removed && (endedForAll || !!endedAt)} removed={removed} secondsInRoom={Math.round((Date.now() - joinedAt.current) / 1000)} guest={guest} />;
  }
  if (callingState === CallingState.JOINING || callingState === CallingState.IDLE) return <Loader fullscreen label="Joining the call…" />;

  const disconnected = callingState === CallingState.RECONNECTING || callingState === CallingState.OFFLINE || callingState === CallingState.MIGRATING;
  const startedAt = session?.started_at ? new Date(session.started_at).getTime() : joinedAt.current;
  const elapsed = now ? (now.getTime() - startedAt) / 1000 : 0;
  const recElapsed = now && recStart.current ? (now.getTime() - recStart.current) / 1000 : 0;
  // Everyone gets the Notes tab; the server decides what each person may read.
  const showNotes = true;
  const openChat = () => {
    setTab("chat");
    if (isDesktop) setPanelOpenDesktop(true);
    else setPanel("chat");
  };
  const openPeople = () => {
    setTab("people");
    if (isDesktop) setPanelOpenDesktop(true);
    else setPanel("people");
  };
  const url = link;

  return (
    <AdmissionsProvider title={title} onOpen={openPeople}>
    <section className="surface-studio flex h-dvh w-full flex-col gap-3 overflow-hidden bg-canvas p-3 text-content" aria-label={title}>
      {/* ——— header ——— */}
      <header className="flex shrink-0 items-center gap-3 pt-[env(safe-area-inset-top)]">
        <BrandTile size={40} className="hidden sm:grid" />
        <div className="min-w-0 flex-1">
          <h1 className="truncate text-[17px] font-bold tracking-head text-content sm:text-[19px]">{title}</h1>
          <p className="flex items-center gap-2 text-[12px] text-content-3">
            <span>
              {participantCount} {participantCount === 1 ? "participant" : "participants"}
            </span>
            <span className="h-1 w-1 rounded-full bg-content-3" />
            <span className="font-mono">{timecode(elapsed)}</span>
            <span className="relative hidden h-4 overflow-hidden sm:block">
              <span ref={tickerEl} className="block font-semibold text-brand opacity-0" aria-live="polite">
                · {ticker?.text}
              </span>
            </span>
          </p>
        </div>

        <WaitingPill onOpen={openPeople} />

        {isRecording && (
          <span ref={tally} role="status" className="flex items-center gap-2 rounded-full bg-danger/15 py-1.5 pl-2 pr-3 text-danger ring-1 ring-inset ring-danger/30">
            <span className="grid h-5 w-5 place-items-center rounded-full bg-white">
              <span className="h-2 w-2 animate-pulse-live rounded-full bg-danger" />
            </span>
            <span className="text-[12px] font-bold">Recording</span>
            <span className="font-mono text-[11.5px]">{timecode(recElapsed)}</span>
          </span>
        )}

        {!guest && (
          <div className="hidden min-w-0 items-center gap-2 rounded-full bg-sheet py-1.5 pl-4 pr-1.5 ring-1 ring-inset ring-hairline md:flex md:w-[300px]">
            <span className="min-w-0 flex-1 truncate font-mono text-[12px] text-content-2">{url.replace(/^https?:\/\//, "")}</span>
            <button onClick={copyInvite} className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-signal text-signal-on" aria-label="Copy invite link">
              <Copy className="h-3.5 w-3.5" strokeWidth={2} />
            </button>
          </div>
        )}

        <button onClick={leave} className="hidden h-11 items-center gap-2 rounded-full bg-danger/15 px-4 text-[13px] font-bold text-danger ring-1 ring-inset ring-danger/30 transition-colors hover:bg-danger hover:text-white sm:flex">
          <LogOut className="h-4 w-4" /> Leave
        </button>
      </header>

      {disconnected && (
        <div role="status" className="flex shrink-0 items-center justify-center gap-2 rounded-full bg-warn/15 py-2 text-[12.5px] font-bold text-warn">
          <DotMark size={14} animated /> Connection dropped. Reconnecting…
        </div>
      )}

      {timeNotice && (
        <div role="status" className="flex shrink-0 items-center justify-center rounded-full bg-warn/15 px-4 py-2 text-center text-[12.5px] font-bold text-warn">
          {timeNotice}
        </div>
      )}

      {/* ——— stage + side column ——— */}
      <div className="flex min-h-0 flex-1">
        <div className="flex min-w-0 flex-1 flex-col gap-3">
          <div className="relative min-h-0 flex-1 overflow-hidden rounded-panel bg-sheet p-2 ring-1 ring-inset ring-hairline">
            <KnockBanner onReview={openPeople} />
            {/* One audio element per remote person, independent of what's on screen. */}
            <ParticipantsAudio participants={remoteParticipants} />
            <div className="h-full">
              <CallLayout layout={layout} />
            </div>
            <MessageToasts meetingTitle={title} onOpenChat={openChat} />
            {participantCount <= 1 && (
              <div ref={alone} className="pointer-events-none absolute inset-x-0 bottom-5 z-10 flex justify-center px-3">
                <div className="pointer-events-auto flex items-center gap-3 rounded-full bg-float py-1.5 pl-4 pr-1.5 ring-1 ring-hairline-strong">
                  <span className="text-[13px] font-semibold text-content">You&apos;re the only one here</span>
                  {!guest && (
                    <button onClick={copyInvite} className="flex h-9 items-center gap-1.5 rounded-full bg-signal px-4 text-[12.5px] font-bold text-signal-on">
                      <Copy className="h-3.5 w-3.5" strokeWidth={2} /> Copy invite
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>

          {/* ——— control bar ——— */}
          <div className="shrink-0 rounded-panel bg-sheet px-3 pb-[max(10px,env(safe-area-inset-bottom))] pt-3 ring-1 ring-inset ring-hairline lg:px-4">
            <div className="flex items-center justify-between gap-2 lg:hidden">
              <MicKey compact />
              <CamKey compact />
              <ReactKey compact />
              <ConsoleKey compact legend="People" label="People" tone={panel === "people" ? "on" : "idle"} badge={participantCount} onClick={() => openTab("people")}>
                <Users />
              </ConsoleKey>
              <ConsoleKey compact legend="More" label={unread.length ? `More, ${unread.length} unread messages` : "More"} badge={unread.length ? (unread.length > 9 ? "9+" : unread.length) : undefined} onClick={() => setMoreOpen(true)}>
                <MoreHorizontal />
              </ConsoleKey>
              <LeaveKey isPersonal={isPersonal} onLeave={leave} onEnd={endForAll} compact />
            </div>
            <div className="hidden items-start lg:grid lg:grid-cols-[1fr_auto_1fr]">
              <div className="flex items-start gap-2">
                <LayoutKey layout={layout} onLayout={setLayout} />
                <ConsoleKey legend="Devices" label="Devices" onClick={() => setDevicesOpen(true)}>
                  <Settings2 />
                </ConsoleKey>
              </div>
              <div className="flex items-start gap-2 rounded-[20px] bg-sunken px-3 pb-2 pt-2 ring-1 ring-inset ring-hairline">
                <MicKey />
                <CamKey />
                <LeaveKey isPersonal={isPersonal} onLeave={leave} onEnd={endForAll} />
                <ShareKey />
                <RecordKey onStopRequest={() => setConfirmStop(true)} />
              </div>
              <div className="flex items-start justify-end gap-2">
                <ReactKey />
                <ConsoleKey legend="Chat" label={unread.length ? `Chat, ${unread.length} unread` : "Chat"} tone={panelOpenDesktop && tab === "chat" ? "on" : "idle"} badge={unread.length ? (unread.length > 9 ? "9+" : unread.length) : undefined} onClick={() => openTab("chat")}>
                  <MessageSquare />
                </ConsoleKey>
                {showNotes && (
                  <ConsoleKey legend="Notes" label="Notes" tone={panelOpenDesktop && tab === "notes" ? "on" : "idle"} onClick={() => openTab("notes")}>
                    <NotebookPen />
                  </ConsoleKey>
                )}
                <Hint label={panelOpenDesktop ? "Hide side panel" : "Show side panel"}>
                  <ConsoleKey legend={panelOpenDesktop ? "Hide" : "Panel"} label="Toggle side panel" onClick={() => setPanelOpenDesktop((v) => !v)}>
                    {panelOpenDesktop ? <PanelRightClose /> : <PanelRightOpen />}
                  </ConsoleKey>
                </Hint>
              </div>
            </div>
          </div>
        </div>

        {isDesktop && (
          <aside ref={aside} className="h-full shrink-0 overflow-hidden" style={{ width: PANEL_W, marginLeft: 12 }} aria-label="Side panel">
            <div className="flex h-full flex-col overflow-hidden rounded-panel bg-sheet ring-1 ring-inset ring-hairline" style={{ width: PANEL_W }}>
              {panelOpenDesktop && <StudioPanel tab={tab} onTab={setTab} onClose={() => setPanelOpenDesktop(false)} showNotes={showNotes} participantCount={participantCount} />}
            </div>
          </aside>
        )}
      </div>

      {!isDesktop && (
        <Sheet open={panel !== null} onOpenChange={(o) => !o && setPanel(null)}>
          <SheetContent side="bottom" hideClose className="surface-studio h-[80dvh] p-0">
            <SheetTitle className="sr-only">{panel === "chat" ? "Chat" : panel === "notes" ? "Notes" : "People"}</SheetTitle>
            {panel && <StudioPanel tab={panel} onTab={setPanel} onClose={() => setPanel(null)} showNotes={showNotes} participantCount={participantCount} />}
          </SheetContent>
        </Sheet>
      )}

      <MoreSheet
        open={moreOpen}
        onOpenChange={setMoreOpen}
        layout={layout}
        onLayout={setLayout}
        onDevices={() => setDevicesOpen(true)}
        onStopRecording={() => setConfirmStop(true)}
        onPanel={(t) => setPanel(t)}
        showNotes={showNotes}
      />
      <DevicesSheet open={devicesOpen} onOpenChange={setDevicesOpen} side={isDesktop ? "right" : "bottom"} />
      <StopRecordingDialog open={confirmStop} onOpenChange={setConfirmStop} />
      <span className="sr-only" aria-live="polite">
        {isRecording ? "This meeting is being recorded." : ""}
      </span>
    </section>
    </AdmissionsProvider>
  );
}
