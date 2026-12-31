"use client";

import { useCall, useCallStateHooks } from "@stream-io/video-react-sdk";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";

import { listMessages, markMeetingChatRead, sendMessage } from "@/actions/chat.actions";
import { desktopAlertsAllowed, usePolling } from "@/hooks/usePolling";

import { useMeetingInfo } from "./MeetingContext";

export type ChatMessage = { id: string; authorId: string | null; authorName: string; body: string; createdAt: Date };

type ChatState = {
  messages: ChatMessage[];
  unread: ChatMessage[];
  isMine: (m: ChatMessage) => boolean;
  send: (body: string) => Promise<boolean>;
  markRead: () => void;
  /** The panel tells us when the chat is on screen, so arriving messages count as read. */
  setVisible: (v: boolean) => void;
  visible: boolean;
};

const Ctx = createContext<ChatState | null>(null);
const CHAT_EVENT = "syntra.chat";
const readKey = (meetingId: string) => `syntra-chat-read:${meetingId}`;
const byTime = (a: ChatMessage, b: ChatMessage) => +new Date(a.createdAt) - +new Date(b.createdAt);

function readStored(meetingId: string): number | null {
  try {
    const v = localStorage.getItem(readKey(meetingId));
    return v ? Number(v) : null;
  } catch {
    return null;
  }
}

/**
 * The call's chat, owned once per room: messages, unread state and sending.
 *
 * Delivery: messages are persisted by the server action; the sender then
 * fires a Stream custom event so every other client refreshes immediately.
 * A slow poll covers anyone who missed the event (reconnects, late joins);
 * in a hidden tab it runs only if desktop alerts depend on it.
 *
 * Unread: "read up to" timestamp per meeting in localStorage, so every tab of
 * the same browser agrees (storage events). Signed-in users also get their
 * grouped server notification cleared, which syncs read state across devices.
 * Messages from before you first opened this meeting are not treated as new.
 */
export function ChatProvider({ children }: { children: ReactNode }) {
  const call = useCall();
  const { meetingId, guest } = useMeetingInfo();
  const { useLocalParticipant } = useCallStateHooks();
  const me = useLocalParticipant();
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [readUpTo, setReadUpTo] = useState<number>(() => readStored(meetingId) ?? Date.now());
  const [visible, setVisible] = useState(false);
  const mine = useRef<Set<string>>(new Set());

  const load = useCallback(async () => {
    const rows = await listMessages(meetingId);
    setMessages([...rows].sort(byTime));
  }, [meetingId]);
  // A fallback; instant updates come from the custom event below.
  const refresh = usePolling(load, 5000, { whileHidden: desktopAlertsAllowed });

  // First visit to this meeting's chat: start the read marker now.
  useEffect(() => {
    if (readStored(meetingId) === null) {
      try {
        localStorage.setItem(readKey(meetingId), String(Date.now()));
      } catch {}
    }
  }, [meetingId]);

  useEffect(() => {
    if (!call) return;
    const off = call.on("custom", (event) => {
      const custom = (event as { custom?: { type?: string } }).custom;
      if (custom?.type === CHAT_EVENT) refresh();
    });
    return () => off();
  }, [call, refresh]);

  // Other tabs marking this chat read.
  useEffect(() => {
    const onStorage = (e: StorageEvent) => {
      if (e.key === readKey(meetingId) && e.newValue) setReadUpTo(Number(e.newValue));
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, [meetingId]);

  const isMine = useCallback(
    (m: ChatMessage) => mine.current.has(m.id) || (!!m.authorId && m.authorId === me?.userId) || (guest && !m.authorId && m.authorName === me?.name),
    [me?.userId, me?.name, guest]
  );

  const markRead = useCallback(() => {
    const latest = messages.length ? Math.max(Date.now(), +new Date(messages[messages.length - 1].createdAt)) : Date.now();
    setReadUpTo(latest);
    try {
      localStorage.setItem(readKey(meetingId), String(latest));
    } catch {}
    if (!guest) markMeetingChatRead(meetingId).catch(() => {});
  }, [messages, meetingId, guest]);

  // While the chat is on screen, everything that arrives is read.
  useEffect(() => {
    if (visible && messages.length && +new Date(messages[messages.length - 1].createdAt) > readUpTo) markRead();
  }, [visible, messages, readUpTo, markRead]);

  const unread = useMemo(() => messages.filter((m) => +new Date(m.createdAt) > readUpTo && !isMine(m)), [messages, readUpTo, isMine]);

  const send = useCallback(
    async (body: string) => {
      const res = await sendMessage({ meetingId, body });
      if (!res.ok) return false;
      mine.current.add(res.id);
      // Nudge everyone else in the call to fetch now rather than on their next poll.
      call?.sendCustomEvent({ type: CHAT_EVENT, id: res.id }).catch(() => {});
      await refresh();
      return true;
    },
    [meetingId, call, refresh]
  );

  const value = useMemo(() => ({ messages, unread, isMine, send, markRead, setVisible, visible }), [messages, unread, isMine, send, markRead, visible]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useChat() {
  const v = useContext(Ctx);
  if (!v) throw new Error("useChat must be used inside <ChatProvider>");
  return v;
}
