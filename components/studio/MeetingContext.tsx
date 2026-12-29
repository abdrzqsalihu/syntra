"use client";

import { createContext, useContext, type ReactNode } from "react";

import {
  guestMeetingRole,
  guestMuteInMeeting,
  guestRemoveFromMeeting,
  guestRespondToJoinRequest,
  guestStartRecording,
} from "@/actions/guest.actions";
import { getMyMeetingRole, muteInMeeting, removeFromMeeting, respondToJoinRequest, startMeetingRecording } from "@/actions/meeting.actions";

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
  respond: (callId: string, targetId: string, allow: boolean) => Promise<{ ok: true } | { ok: false; message: string }>;
  remove: (callId: string, targetId: string) => Promise<void>;
  mute: (callId: string, targetId: string | "all") => Promise<void>;
  /** Server-checked (role + plan allowance); returns a message instead of throwing so it reaches the toast intact. */
  startRecording: (callId: string) => Promise<{ ok: true } | { ok: false; message: string }>;
};

const memberModeration: Moderation = { role: getMyMeetingRole, respond: respondToJoinRequest, remove: removeFromMeeting, mute: muteInMeeting, startRecording: startMeetingRecording };
const guestModeration: Moderation = { role: guestMeetingRole, respond: guestRespondToJoinRequest, remove: guestRemoveFromMeeting, mute: guestMuteInMeeting, startRecording: guestStartRecording };

const Ctx = createContext<(MeetingInfo & { moderation: Moderation; link: string }) | null>(null);

export function MeetingProvider({ info, children }: { info: MeetingInfo; children: ReactNode }) {
  const origin = typeof window !== "undefined" ? (process.env.NEXT_PUBLIC_BASE_URL || window.location.origin).replace(/\/+$/, "") : "";
  return (
    <Ctx.Provider value={{ ...info, moderation: info.guest ? guestModeration : memberModeration, link: `${origin}/meeting/${info.code}` }}>
      {children}
    </Ctx.Provider>
  );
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
