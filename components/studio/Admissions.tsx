"use client";

import { useCall, useCallStateHooks } from "@stream-io/video-react-sdk";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";

import { useToast } from "@/hooks/use-toast";
import { usePolling } from "@/hooks/usePolling";
import { knocksOf, newAlerts, type Admissions, type Alerted, type Knock } from "@/lib/admission";
import { desktopNotify } from "@/lib/desktop-notify";
import { joinSoundOn, playKnock } from "@/lib/knock-sound";

import { useMeetingRole } from "./Console";
import { useMeetingInfo } from "./MeetingContext";

type State = Admissions & {
  /** What still needs an answer, minus what you have just answered. */
  knocks: Knock[];
  answer: (k: Knock, allow: boolean) => Promise<void>;
  /** For someone turned away: may they ask again? */
  setCanRejoin: (id: string, name: string, allow: boolean) => Promise<void>;
  busy: string | null;
};

const NOBODY: Admissions = { waiting: [], turnedAway: [] };
const Ctx = createContext<State>({ ...NOBODY, knocks: [], answer: async () => {}, setCanRejoin: async () => {}, busy: null });
export const useAdmissions = () => useContext(Ctx);

const ALERTED = "syntra-door-alerted";
const readAlerted = (): Alerted[] => {
  try {
    const v = JSON.parse(localStorage.getItem(ALERTED) || "[]");
    return Array.isArray(v) ? v : [];
  } catch {
    return [];
  }
};

/**
 * The meeting's door, for the host and meeting admins; empty for everyone
 * else. The server's list is the only source: Stream's member events (and a
 * slow poll, for one that was missed) say when to read it again, so every
 * admin's screen follows whoever answers first.
 *
 * Each request makes one sound and, when the meeting isn't in front of you,
 * one browser notification. What has been announced is kept in this browser,
 * shared by its tabs, so reconnecting or reloading doesn't announce it again.
 */
export function AdmissionsProvider({ title, onOpen, children }: { title: string; onOpen: () => void; children: ReactNode }) {
  const call = useCall();
  const { toast } = useToast();
  const { meetingId, moderation } = useMeetingInfo();
  const { canModerate } = useMeetingRole();
  const { useCallMembers, useSpeakerState } = useCallStateHooks();
  const members = useCallMembers();
  const { selectedDevice: speaker } = useSpeakerState();
  const [list, setList] = useState<Admissions>(NOBODY);
  const [answered, setAnswered] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async () => setList((await moderation.admissions(meetingId)) ?? NOBODY), [moderation, meetingId]);
  // Also in a hidden tab: that is when the host most needs to hear about it.
  const refresh = usePolling(load, 15_000, { enabled: canModerate && !!call, whileHidden: () => true });

  const door = (members ?? [])
    .filter((m) => m.role === "pending" || m.custom?.removed)
    .map((m) => `${m.user_id} ${m.role} ${JSON.stringify(m.custom)}`)
    .sort()
    .join("\n");
  useEffect(() => {
    if (canModerate) refresh();
  }, [door, canModerate, refresh]);

  const shown = canModerate ? list : NOBODY;
  const knocks = useMemo(() => knocksOf(shown).filter((k) => !answered.has(k.key)), [shown, answered]);

  /* ——— announcing ——— */
  const open = useRef(onOpen);
  open.current = onOpen;
  const posted = useRef(new Map<string, () => void>());
  useEffect(() => {
    // Answered here, by another admin, or withdrawn: its notification goes too.
    for (const [key, close] of posted.current) {
      if (knocks.some((k) => k.key === key)) continue;
      close();
      posted.current.delete(key);
    }
    // Read afresh each time: another tab of this browser may have announced it.
    const scoped = knocks.map((k) => ({ ...k, key: `${meetingId}:${k.key}`, id: `${meetingId}:${k.id}` }));
    const { fresh, alerted } = newAlerts(scoped, readAlerted(), Date.now());
    if (alerted.length) {
      try {
        localStorage.setItem(ALERTED, JSON.stringify(alerted));
      } catch {}
    }
    if (!fresh.length) return;
    if (joinSoundOn()) playKnock(speaker);
    if (document.visibilityState === "visible" && document.hasFocus()) return;
    for (const k of fresh) {
      const { name, previously } = k.person;
      posted.current.set(
        k.key.slice(meetingId.length + 1),
        desktopNotify(k.kind === "waiting" ? `${name} wants to join` : `${name} tried to come back`, {
          body: previously === "removed" ? `${title} · removed from this meeting earlier` : title,
          tag: `syntra-door-${k.id}`,
          onClick: () => open.current(),
        })
      );
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- a new speaker or title is not a new request
  }, [knocks, meetingId]);
  useEffect(() => {
    const all = posted.current;
    return () => all.forEach((close) => close());
  }, []);

  // The count in the tab's title, for as long as someone is waiting.
  const waiting = knocks.filter((k) => k.kind === "waiting").length;
  useEffect(() => {
    if (!waiting) return;
    const before = document.title;
    document.title = `(${waiting} waiting) ${before}`;
    return () => {
      document.title = before;
    };
  }, [waiting]);

  /* ——— answering ——— */
  const settle = useCallback(
    async (id: string, failed: string, ask: () => Promise<{ ok: true; note?: string } | { ok: false; message: string }>) => {
      setBusy(id);
      try {
        const r = await ask();
        if (!r.ok) toast({ title: failed, description: r.message, variant: "destructive" });
        else if (r.note) toast({ title: r.note });
        await refresh();
        return r.ok;
      } catch (e) {
        console.error(e);
        toast({ title: failed, description: "Try again in a moment.", variant: "destructive" });
        return false;
      } finally {
        setBusy(null);
      }
    },
    [refresh, toast]
  );

  const answer = useCallback(
    async (k: Knock, allow: boolean) => {
      setAnswered((s) => new Set(s).add(k.key));
      const ok = await settle(k.id, allow ? "Couldn't let them in" : "Couldn't answer that request", () =>
        k.kind === "waiting" ? moderation.respond(meetingId, k.id, allow) : moderation.setCanRejoin(meetingId, k.id, allow)
      );
      if (ok) return;
      setAnswered((s) => {
        const next = new Set(s);
        next.delete(k.key);
        return next;
      });
    },
    [settle, moderation, meetingId]
  );

  const setCanRejoin = useCallback(
    async (id: string, name: string, allow: boolean) => {
      const ok = await settle(id, "Couldn't change that", () => moderation.setCanRejoin(meetingId, id, allow));
      if (ok) toast({ title: allow ? `${name} can ask to join again` : `${name} will be kept out`, description: allow ? "You'll be asked before they come in." : undefined });
    },
    [settle, moderation, meetingId, toast]
  );

  const value = useMemo(() => ({ ...shown, knocks, answer, setCanRejoin, busy }), [shown, knocks, answer, setCanRejoin, busy]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
