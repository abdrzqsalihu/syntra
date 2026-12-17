import { ArrowLeft, Check, Gavel, Video, X } from "lucide-react";
import Link from "next/link";

import { BrandTile } from "@/components/brand/DotMark";

/**
 * Sign-in: the product's own surfaces, not a marketing page. On the left a
 * Electric Violet-accented panel with real interface fragments (a join request, a decision,
 * a meeting starting); on the right Clerk's card.
 */
export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="auth-surface surface-studio grid min-h-dvh gap-3 bg-canvas p-3 text-content lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)]">
      <aside className="tone-signal relative hidden flex-col justify-between overflow-hidden rounded-[26px] bg-sheet p-10 ring-1 ring-inset ring-hairline lg:flex">
        <Link href="/" aria-label="Syntra home" className="flex w-fit items-center gap-2.5">
          <BrandTile size={38} />
          <span className="text-[20px] font-bold tracking-head">Syntra</span>
        </Link>

        <div className="relative mx-auto w-full max-w-[460px]">
          <div className="flex items-center gap-3 rounded-full bg-canvas/80 py-1.5 pl-1.5 pr-1.5 ring-1 ring-hairline-strong">
            <span className="grid h-10 w-10 place-items-center rounded-full bg-[#A97A2E] text-white text-[13px] font-bold">AN</span>
            <div className="flex-1">
              <p className="text-[11px] font-semibold text-content-3">Request to join</p>
              <p className="text-[14px] font-bold">Andrew Nelson</p>
            </div>
            <span className="grid h-10 w-10 place-items-center rounded-full bg-danger text-white">
              <X className="h-[18px] w-[18px]" strokeWidth={2.4} />
            </span>
            <span className="grid h-10 w-10 place-items-center rounded-full bg-signal text-signal-on">
              <Check className="h-[18px] w-[18px]" strokeWidth={2.4} />
            </span>
          </div>
          <div className="ml-10 mt-4 rounded-[20px] bg-canvas/80 p-4 ring-1 ring-hairline-strong">
            <p className="flex items-center gap-2 text-[12px] font-semibold text-content-3">
              <Gavel className="h-3.5 w-3.5" /> Decision · Product sync
            </p>
            <p className="mt-2 rounded-2xl bg-gold px-3.5 py-2.5 text-[13.5px] font-semibold text-gold-on">Ship the new onboarding to all teams on Monday.</p>
          </div>
          <div className="mt-4 flex items-center gap-3 rounded-[20px] bg-canvas/80 p-4 ring-1 ring-hairline-strong">
            <span className="grid h-11 w-11 place-items-center rounded-2xl bg-signal text-signal-on">
              <Video className="h-5 w-5" />
            </span>
            <div className="flex-1">
              <p className="text-[13.5px] font-bold">Design review</p>
              <p className="text-[12px] text-content-3">Starts in 12 minutes · 6 invited</p>
            </div>
            <span className="rounded-full bg-content px-3.5 py-1.5 text-[12px] font-bold text-canvas">Join</span>
          </div>
        </div>

        <div>
          <h2 className="max-w-[30rem] text-[34px] font-bold leading-[1.1] tracking-head">Meetings that leave something behind.</h2>
          <p className="mt-3 max-w-[28rem] text-[14px] leading-relaxed text-content-2">Video rooms, recordings, decisions and follow-ups for your team, in one place.</p>
        </div>
      </aside>

      <main className="relative flex flex-col items-center justify-center px-4 py-16">
        <Link href="/" className="absolute left-4 top-4 flex h-10 items-center gap-1.5 rounded-full px-4 text-[13px] font-semibold text-content-2 ring-1 ring-inset ring-hairline transition-colors hover:text-content sm:left-6 sm:top-6">
          <ArrowLeft className="h-3.5 w-3.5" aria-hidden /> Back
        </Link>
        <div className="mb-8 flex items-center gap-2.5 lg:hidden">
          <BrandTile size={36} />
          <span className="text-[19px] font-bold tracking-head">Syntra</span>
        </div>
        <div className="flex w-full justify-center">{children}</div>
      </main>
    </div>
  );
}
