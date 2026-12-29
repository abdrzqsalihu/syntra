"use client";

import { useCall, useCallStateHooks } from "@stream-io/video-react-sdk";
import { Check, X } from "lucide-react";
import { useLayoutEffect, useRef, useState } from "react";

import { Avatar } from "@/components/ui/bits";
import { useToast } from "@/hooks/use-toast";
import { dur, ease, gsap, prefersReducedMotion } from "@/lib/motion";

import { useMeetingRole } from "./Console";
import { useMeetingInfo } from "./MeetingContext";

/**
 * Join requests for the host and meeting admins: a floating capsule per person at the top of
 * the stage -- avatar, "Request to join", their name, and round deny / let-in
 * buttons. Drops in on arrival, lifts away once answered.
 */
export default function KnockBanner() {
  const call = useCall();
  const { toast } = useToast();
  const { useCallMembers } = useCallStateHooks();
  const members = useCallMembers();
  const { canModerate } = useMeetingRole();
  const { moderation } = useMeetingInfo();
  const [answered, setAnswered] = useState<Set<string>>(new Set());
  const box = useRef<HTMLDivElement>(null);
  const seen = useRef<Set<string>>(new Set());

  // The host and any meeting admin can answer the door.
  const pending = canModerate ? (members ?? []).filter((m) => m.role === "pending" && m.custom?.status !== "denied" && !answered.has(m.user_id)) : [];

  useLayoutEffect(() => {
    pending.forEach((m) => {
      if (seen.current.has(m.user_id)) return;
      seen.current.add(m.user_id);
      const el = box.current?.querySelector(`[data-knock="${m.user_id}"]`);
      if (el && !prefersReducedMotion()) gsap.from(el, { y: -24, autoAlpha: 0, scale: 0.96, duration: dur.lg, ease: ease.enter });
    });
  });

  if (!call || pending.length === 0) return null;

  const answer = async (id: string, allow: boolean) => {
    const el = box.current?.querySelector(`[data-knock="${id}"]`);
    const done = () => setAnswered((s) => new Set(s).add(id));
    if (el && !prefersReducedMotion()) gsap.to(el, { y: -16, autoAlpha: 0, scale: 0.97, duration: dur.sm, ease: ease.exit, onComplete: done });
    else done();
    try {
      const r = await moderation.respond(call.id, id, allow);
      if (!r.ok) {
        setAnswered((s) => {
          const next = new Set(s);
          next.delete(id);
          return next;
        });
        toast({ title: "Couldn't let them in", description: r.message, variant: "destructive" });
      }
    } catch (e) {
      console.error(e);
      setAnswered((s) => {
        const next = new Set(s);
        next.delete(id);
        return next;
      });
      toast({ title: "Couldn't answer that request", description: "Try again in a moment.", variant: "destructive" });
    }
  };

  return (
    <div ref={box} role="region" aria-live="polite" aria-label="Requests to join" className="pointer-events-none absolute inset-x-0 top-4 z-30 flex flex-col items-center gap-2 px-3">
      {pending.map((m) => {
        const name = m.user?.name || m.user_id;
        return (
          <div key={m.user_id} data-knock={m.user_id} className="pointer-events-auto flex items-center gap-3 rounded-full bg-float py-1.5 pl-1.5 pr-1.5 ring-1 ring-hairline-strong">
            <Avatar name={name} src={m.user?.image} size={38} />
            <div className="min-w-0 pr-2">
              <p className="text-[11px] font-semibold text-content-3">Request to join</p>
              <p className="max-w-[12rem] truncate text-[14px] font-bold text-content">{name}</p>
            </div>
            <button onClick={() => answer(m.user_id, false)} className="grid h-10 w-10 place-items-center rounded-full bg-danger text-white transition-transform hover:scale-105" aria-label={`Deny ${name}`}>
              <X className="h-[18px] w-[18px]" strokeWidth={2.4} />
            </button>
            <button onClick={() => answer(m.user_id, true)} className="grid h-10 w-10 place-items-center rounded-full bg-signal text-signal-on transition-transform hover:scale-105" aria-label={`Let ${name} in`}>
              <Check className="h-[18px] w-[18px]" strokeWidth={2.4} />
            </button>
          </div>
        );
      })}
    </div>
  );
}
