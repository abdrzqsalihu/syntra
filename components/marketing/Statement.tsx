import { CheckCircle2 } from "lucide-react";

import Reveal from "./Reveal";

const proof = ["Instant and scheduled meetings", "Automatic recordings", "Decisions and follow-ups, not meeting notes nobody reads"];

/**
 * The product philosophy, stated once, plainly -- a bridge between the
 * hero's visual and the bento grid's detail, not a second oversized headline.
 */
export default function Statement() {
  return (
    <section className="border-b border-hairline bg-canvas py-20 sm:py-24">
      <div className="mx-auto max-w-[1320px] px-5 sm:px-8">
        <Reveal>
          <div className="grid gap-8 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,0.9fr)] lg:gap-16">
            <p className="max-w-[26ch] text-[clamp(1.5rem,2.6vw,2.1rem)] font-bold leading-[1.25] tracking-head text-content">
              Most video calls end and everything in them goes with it. Syntra treats the meeting as the start of the work, not the whole of it.
            </p>
            <ul className="flex flex-col gap-3 self-center">
              {proof.map((p) => (
                <li key={p} className="flex items-start gap-2.5 text-[14.5px] text-content-2">
                  <CheckCircle2 className="mt-0.5 h-[18px] w-[18px] shrink-0 text-content-3" strokeWidth={1.8} />
                  {p}
                </li>
              ))}
            </ul>
          </div>
        </Reveal>
      </div>
    </section>
  );
}
