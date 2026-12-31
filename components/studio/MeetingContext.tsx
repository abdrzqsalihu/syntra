"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type MutableRefObject, type ReactNode } from "react";

import {
  guestAdmissions,
  guestMeetingLimits,
  guestMeetingRole,
  guestMuteInMeeting,
  guestPrepareToJoin,
  guestRemoveFromMeeting,
  guestRespondToJoinRequest,
  guestSetCanRejoin,
  guestStartRecording,
  guestStopRecording,
} from "@/actions/guest.actions";
import {
  getAdmissions,
  getMeetingLimits,
  getMyMeetingRole,
  muteInMeeting,
  prepareToJoin,
  removeFromMeeting,
  respondToJoinRequest,
  setCanRejoin,
  startMeetingRecording,
  stopMeetingRecording,
} from "@/actions/meeting.actions";
import type { AdmissionAnswer, Admissions } from "@/lib/admission";

/**
 * What the room needs to know about the meeting it's in, beyond Stream state:
 * the short code for links, whether it's a personal room, whether the viewer
 * is a guest -- and the moderation actions for that identity (guest actions
 * read the meeting-scoped guest cookie; member actions read Clerk).
 */
export type MeetingInfo = {
  meetingId: string;
  code: string;
  isPersonal: boolean;
  guest: boolean;
};

type Moderation = {
  role: (callId: string) => Promise<{ isHost: boolean; isCohost: boolean; hostId: string | null }>;
  /** Who is waiting and who was turned away; null when the viewer may not see it. */
  admissions: (callId: string) => Promise<Admissions | null>;
  respond: (callId: string, targetId: string, allow: boolean) => Promise<AdmissionAnswer>;
  /** Someone turned away: let them ask again, or keep them out. */
  setCanRejoin: (callId: string, targetId: string, allow: boolean) => Promise<AdmissionAnswer>;
  remove: (callId: string, targetId: string) => Promise<void>;
  mute: (callId: string, targetId: string | "all") => Promise<void>;
  /** Server-checked (role + plan allowance); returns a message instead of throwing so it reaches the toast intact. */
  startRecording: (callId: string) => Promise<{ ok: true } | { ok: false; message: string }>;
  stopRecording: (callId: string) => Promise<{ ok: true } | { ok: false; message: string }>;
  /** Asked right before joining: takes a place in the call, or says why there isn't one. */
  prepareToJoin: (callId: string) => Promise<{ ok: true } | { ok: false; title: string; message: string }>;
  /** Seconds left in the call and in its recording. Asking also applies a limit that has been reached. */
  limits: (callId: string) => Promise<{ endsInS: number | null; recordingEndsInS: number | null }>;
};

const memberModeration: Moderation = { role: getMyMeetingRole, admissions: getAdmissions, setCanRejoin, respond: respondToJoinRequest, remove: removeFromMeeting, mute: muteInMeeting, startRecording: startMeetingRecording, stopRecording: stopMeetingRecording, prepareToJoin, limits: getMeetingLimits };
const guestModeration: Moderation = { role: guestMeetingRole, admissions: guestAdmissions, setCanRejoin: guestSetCanRejoin, respond: guestRespondToJoinRequest, remove: guestRemoveFromMeeting, mute: guestMuteInMeeting, startRecording: guestStartRecording, stopRecording: guestStopRecording, prepareToJoin: guestPrepareToJoin, limits: guestMeetingLimits };

export type Background = "none" | "light" | "strong";
const BACKGROUND_KEY = "syntra-background";

/** What was set up in the waiting room, for the lobby to carry on with. The chosen devices are remembered by Stream's SDK. */
export type DeviceSetup = { camera: boolean; microphone: boolean };

type Value = MeetingInfo & {
  moderation: Moderation;
  link: string;
  setup: MutableRefObject<DeviceSetup | null>;
  background: Background;
  setBackground: (b: Background) => void;
};

const Ctx = createContext<Value | null>(null);

export function MeetingProvider({ info, children }: { info: MeetingInfo; children: ReactNode }) {
  const origin = typeof window !== "undefined" ? (process.env.NEXT_PUBLIC_BASE_URL || window.location.origin).replace(/\/+$/, "") : "";
  const { meetingId, code, isPersonal, guest } = info;
  const setup = useRef<DeviceSetup | null>(null);
  const [background, setChosen] = useState<Background>("none");
  useEffect(() => {
    try {
      const v = localStorage.getItem(BACKGROUND_KEY);
      if (v === "light" || v === "strong") setChosen(v);
    } catch {}
  }, []);
  const setBackground = useCallback((b: Background) => {
    setChosen(b);
    try {
      localStorage.setItem(BACKGROUND_KEY, b);
    } catch {}
  }, []);
  const value = useMemo(
    () => ({ meetingId, code, isPersonal, guest, moderation: guest ? guestModeration : memberModeration, link: `${origin}/meeting/${code}`, setup, background, setBackground }),
    [meetingId, code, isPersonal, guest, origin, background, setBackground]
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useMeetingInfo() {
  const v = useContext(Ctx);
  if (!v) throw new Error("useMeetingInfo must be used inside <MeetingProvider>");
  return v;
}

/** The same, or null outside a meeting (screens that can render either way). */
export function useOptionalMeetingInfo() {
  return useContext(Ctx);
}
