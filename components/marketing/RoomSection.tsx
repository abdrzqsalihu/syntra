"use client";

import { Eye, Link2, ShieldCheck } from "lucide-react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { useState } from "react";

import { SectionHead } from "./Chrome";
import { DUR, EASE } from "./motion";
import Reveal from "./Reveal";
import RoomScreen, { type KeyId, type RoomTab } from "./screens/Room";
import Screen from "./screens/Screen";

/** What each control on the room's bar does, in the bar's own order. */
const CONTROLS: Record<KeyId, { title: string; body: string }> = {
  layout: { title: "Layouts", body: "Gallery, speaker, spotlight, side by side and more. Pick the view that suits the conversation." },
  devices: { title: "Devices", body: "Switch camera, microphone or speakers without leaving the call." },
  mic: { title: "Mute", body: "Mute and unmute. Everyone can see who's muted." },
  camera: { title: "Camera", body: "Turn your camera off and your tile shows your initials." },
  leave: { title: "Leave", body: "Leave the call, or end it for everyone if you're the host." },
  share: { title: "Screen sharing", body: "Show your whole screen or just one window." },
  record: { title: "Recording", body: "Record when you need to. Everyone can see it's on, and the recording appears on the meeting's page afterwards." },
  react: { title: "Reactions", body: "Agree or applaud without interrupting. Your reaction shows on your tile." },
  chat: { title: "Chat", body: "Send messages during the call. You'll get a nudge when a new one arrives." },
  notes: { title: "Notes and decisions", body: "Take notes while people talk and mark the important ones as decisions. They're saved to the meeting as you go." },
  panel: { title: "Side panel", body: "Open People, Chat or Notes beside the call, and hide it when you want more room." },
};

const ALSO = [
  { icon: ShieldCheck, title: "Co-hosts", body: "Let someone else run a meeting without making them the owner." },
  { icon: Link2, title: "Short links", body: "Every meeting has a short code that's easy to read out." },
  { icon: Eye, title: "Note visibility", body: "Choose who can see a meeting's notes and decisions." },
];

/**
 * The room on its own ground -- the dark studio surface, in both themes,
 * because that is where meetings happen. It opens on the people in the call
 * and Sam waiting at the door; its own control bar is the guide:
 * press any key and it lights up, with a line underneath about what it
 * does; Chat, Notes and Panel open the side panel as they do in the app.
 * Sam is waiting at the door.
 */
export default function RoomSection() {
  const reduce = useReducedMotion();
  const [picked, setPicked] = useState<KeyId>("share");
  const [tab, setTab] = useState<RoomTab>("people");
  const [asking, setAsking] = useState(true);
  const [joined, setJoined] = useState(false);
  const control = CONTROLS[picked];

  const press = (id: KeyId) => {
    setPicked(id);
    if (id === "chat" || id === "notes") setTab(id);
    if (id === "panel") setTab("people");
  };

  return (
    <section id="room" className="scroll-mt-24 px-2 sm:px-4 lg:px-6">
      <div className="surface-studio relative overflow-hidden rounded-[28px] bg-canvas px-4 pb-12 pt-12 text-content sm:px-8 sm:pb-16 sm:pt-16 lg:rounded-[32px] lg:pb-24 lg:pt-24">
        {/* one low light over the room, and a fine rule of the studio grid at the top edge */}
        <div aria-hidden className="pointer-events-none absolute inset-x-0 top-0 h-[70%] bg-[radial-gradient(55%_55%_at_50%_0%,rgb(143_124_206/0.16),transparent_70%)]" />
        <div aria-hidden className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-white/15 to-transparent" />

        <div className="relative mx-auto max-w-[1320px] 2xl:max-w-[1440px]">
          <Reveal>
            <SectionHead
              statement="Run the whole call from one bar."
              continuation={
                asking ? "Try it: let Sam in, then press any button." : joined ? "Sam is in. Now press any button." : "Press any button to see what it does."
              }
            />
          </Reveal>

          <Reveal delay={0.08} className="mt-8 sm:mt-10 lg:mt-12">
            <div data-cursor="You" className="overflow-hidden rounded-[22px] ring-1 ring-inset ring-hairline">
              <Screen design={1280}>
                {(c) => (
                  <RoomScreen
                    compact={c}
                    written={3}
                    joined={joined}
                    asking={asking}
                    onAdmit={() => (setAsking(false), setJoined(true))}
                    onDeny={() => setAsking(false)}
                    highlight={picked}
                    onKey={press}
                    tab={tab}
                    onTab={setTab}
                  />
                )}
              </Screen>
            </div>
          </Reveal>

          {/* what the pressed key does */}
          <div className="mx-auto mt-6 flex min-h-[112px] max-w-[640px] flex-col items-center text-center sm:mt-8 sm:min-h-[96px]" aria-live="polite">
            <AnimatePresence mode="wait" initial={false}>
              <motion.div
                key={picked}
                initial={reduce ? false : { opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={reduce ? undefined : { opacity: 0, y: -6 }}
                transition={{ duration: DUR.swap, ease: EASE.out }}
              >
                <p className="mk-h3">{control.title}</p>
                <p className="mk-lead mt-1.5 text-balance">{control.body}</p>
              </motion.div>
            </AnimatePresence>
          </div>

          <ul className="mt-8 grid gap-x-12 gap-y-5 border-t border-hairline pt-8 sm:mt-12 sm:grid-cols-3 sm:pt-10 lg:mt-16">
            {ALSO.map((a) => (
              <li key={a.title} className="flex items-start gap-3.5 text-[14px] leading-[1.55] text-content-2">
                <span className="grid h-9 w-9 shrink-0 place-items-center rounded-[10px] bg-tile text-brand ring-1 ring-inset ring-hairline [&_svg]:h-4 [&_svg]:w-4">
                  <a.icon />
                </span>
                <span>
                  <span className="font-medium text-content">{a.title}.</span> {a.body}
                </span>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </section>
  );
}
