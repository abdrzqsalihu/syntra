import { CircleUserRound, ShieldCheck, Sparkles } from "lucide-react";

import { Avatar } from "@/components/ui/bits";

import ProductShowcase from "./ProductShowcase";
import Reveal from "./Reveal";

const points = [
  { icon: ShieldCheck, title: "Request to join, handled in the open", body: "Someone outside the invite can ask to join; you let them in without leaving the conversation." },
  { icon: Sparkles, title: "Controls that stay out of the way", body: "Mic, camera, screen share and layout -- the room itself, not a toolbar bolted onto a video tile." },
  { icon: CircleUserRound, title: "Recording that doesn't interrupt", body: "Starts quietly, visible to everyone in the room, and lands in the meeting's own history when it ends." },
];

/** A deeper look at the same room the hero showed -- a different moment, the same real interface. */
export default function Room() {
  return (
    <section id="room" className="border-b border-hairline bg-sunken py-20 sm:py-24">
      <div className="mx-auto max-w-[1320px] px-5 sm:px-8">
        <div className="grid gap-12 lg:grid-cols-[minmax(0,0.85fr)_minmax(0,1.15fr)] lg:items-center lg:gap-16">
          <Reveal>
            <p className="text-[13px] font-bold uppercase tracking-[0.14em] text-content-3">In a meeting</p>
            <h2 className="mt-2 max-w-[18ch] text-[clamp(1.6rem,2.8vw,2.3rem)] font-bold leading-[1.2] tracking-head text-content">The room itself, built for the conversation you're actually having.</h2>
            <ul className="mt-7 flex flex-col gap-5">
              {points.map((p) => (
                <li key={p.title} className="flex items-start gap-3.5">
                  <span className="mt-0.5 grid h-9 w-9 shrink-0 place-items-center rounded-full bg-tile text-content-2 ring-1 ring-inset ring-hairline">
                    <p.icon className="h-4 w-4" strokeWidth={1.8} />
                  </span>
                  <div>
                    <p className="text-[14.5px] font-bold text-content">{p.title}</p>
                    <p className="mt-0.5 text-[13.5px] leading-relaxed text-content-2">{p.body}</p>
                  </div>
                </li>
              ))}
            </ul>
          </Reveal>

          <Reveal delay={0.1} className="relative mx-auto w-full max-w-[560px] pt-6 lg:mx-0">
            <ProductShowcase
              decision={false}
              companion={
                <div className="absolute -right-5 -top-6 hidden w-[198px] rounded-2xl border border-hairline bg-sheet p-3 sm:block">
                  <p className="text-[11px] font-semibold text-content-3">6 people · Acme Product</p>
                  <ul className="mt-2.5 flex flex-col gap-2">
                    {["Amara Osei", "Daniel Kim", "Priya Shah"].map((n) => (
                      <li key={n} className="flex items-center gap-2">
                        <Avatar name={n} size={22} presence="online" />
                        <span className="truncate text-[12px] font-semibold text-content">{n}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              }
            />
          </Reveal>
        </div>
      </div>
    </section>
  );
}
