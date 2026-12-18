import { Clock3, Zap } from "lucide-react";

import { AvatarStack } from "@/components/ui/bits";

import Reveal from "./Reveal";

const steps = [
  {
    n: "01",
    title: "Start or schedule",
    body: "Open an instant room, or put a time on the calendar and share the link.",
    fragment: (
      <span className="inline-flex items-center gap-1.5 rounded-full bg-signal px-3 py-1.5 text-[12px] font-bold text-signal-on">
        <Zap className="h-3 w-3" /> Start now
      </span>
    ),
  },
  {
    n: "02",
    title: "Bring the right people in",
    body: "Invite your team, let someone request to join, or hand out a link to anyone else who needs to be there.",
    fragment: <AvatarStack people={[{ name: "Amara Osei" }, { name: "Daniel Kim" }, { name: "Priya Shah" }, { name: "Maya Chen" }]} size={30} />,
  },
  {
    n: "03",
    title: "Capture the conversation",
    body: "Recording runs quietly in the background, visible to everyone in the room.",
    fragment: (
      <span className="inline-flex items-center gap-1.5 rounded-full bg-danger/15 px-3 py-1.5 text-[12px] font-bold text-danger">
        <span className="h-1.5 w-1.5 rounded-full bg-danger" /> REC 12:47
      </span>
    ),
  },
  {
    n: "04",
    title: "Record decisions and notes",
    body: "What actually got decided, written down once, where the rest of the meeting lives.",
    fragment: <span className="inline-flex max-w-[230px] truncate rounded-full bg-gold px-3 py-1.5 text-[12px] font-semibold text-gold-on">Ship the onboarding Monday</span>,
  },
  {
    n: "05",
    title: "Turn outcomes into tasks",
    body: "Follow-ups get an owner and a date, instead of staying a line in someone's notes.",
    fragment: (
      <span className="inline-flex items-center gap-2 rounded-full bg-tile px-3 py-1.5 text-[12px] font-semibold text-content ring-1 ring-inset ring-hairline">
        <span className="h-3 w-3 rounded-[3px] ring-[1.5px] ring-inset ring-content-3" /> Update checklist
      </span>
    ),
  },
  {
    n: "06",
    title: "Return to a clear history",
    body: "Every meeting keeps its recording, its decisions and its tasks, searchable long after the call ends.",
    fragment: (
      <span className="inline-flex items-center gap-2 rounded-full bg-tile px-3 py-1.5 text-[12px] font-semibold text-content-2 ring-1 ring-inset ring-hairline">
        <Clock3 className="h-3 w-3" /> Design review · 2 weeks ago
      </span>
    ),
  },
];

/** Six concrete steps, not three generic icons -- each paired with a small, real fragment of the product rather than a decorative glyph. */
export default function HowItWorks() {
  return (
    <section id="how" className="border-b border-hairline bg-canvas py-20 sm:py-24">
      <div className="mx-auto max-w-[1100px] px-5 sm:px-8">
        <Reveal>
          <p className="text-[13px] font-bold uppercase tracking-[0.14em] text-content-3">How it works</p>
          <h2 className="mt-2 max-w-[26ch] text-[clamp(1.6rem,2.8vw,2.3rem)] font-bold leading-[1.2] tracking-head text-content">From "let's meet" to a record of what happened.</h2>
        </Reveal>

        <div className="relative mt-12">
          <div aria-hidden className="absolute bottom-6 left-[27px] top-6 hidden w-px bg-hairline-strong sm:block" />
          <ol className="flex flex-col gap-10">
            {steps.map((s, i) => (
              <Reveal key={s.n} delay={i * 0.04}>
                <li className="grid grid-cols-[56px_minmax(0,1fr)] items-start gap-5 sm:grid-cols-[56px_minmax(0,1fr)_auto] sm:items-center">
                  <span className="relative z-10 grid h-14 w-14 place-items-center rounded-full bg-sheet font-mono text-[14px] font-bold text-content-3 ring-1 ring-inset ring-hairline">{s.n}</span>
                  <div className="min-w-0">
                    <p className="text-[15.5px] font-bold text-content">{s.title}</p>
                    <p className="mt-1 max-w-[46ch] text-[13.5px] leading-relaxed text-content-2">{s.body}</p>
                  </div>
                  <div className="col-span-2 sm:col-span-1 sm:justify-self-end">{s.fragment}</div>
                </li>
              </Reveal>
            ))}
          </ol>
        </div>
      </div>
    </section>
  );
}
