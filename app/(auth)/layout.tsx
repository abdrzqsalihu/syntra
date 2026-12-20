import { ArrowLeft, Check, Clapperboard, Gavel, Video } from "lucide-react";
import Link from "next/link";

import { BrandTile, DotMark } from "@/components/brand/DotMark";
import { WorkspaceGlyph } from "@/components/ui/bits";

/**
 * Sign-in / sign-up / forgot-password / reset / verify / invitation -- Clerk
 * routes every one of those sub-steps through this same catch-all layout, so
 * everything below (and the overlapping mark on the form shell) persists
 * across all of them automatically.
 *
 * The composition: a believable glimpse of a real Syntra workspace on the
 * left -- one connected thread showing a meeting turn into a decision, a
 * recording and a follow-up, not a scatter of marketing cards -- beside the
 * authentication form on the right, whose own brand mark overlaps its top
 * corner instead of sitting above it as a generic centred card.
 */
export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="auth-surface surface-studio grid min-h-dvh gap-3 bg-canvas p-3 text-content lg:grid-cols-[minmax(0,1.05fr)_minmax(0,1fr)]">
      <aside className="relative hidden flex-col overflow-hidden rounded-[28px] border border-hairline bg-sheet lg:flex">
        {/* a quiet printed texture, not a light source */}
        <div
          aria-hidden
          className="pointer-events-none absolute inset-0 opacity-70"
          style={{ backgroundImage: "radial-gradient(rgb(var(--sy-content) / 0.045) 1px, transparent 1.2px)", backgroundSize: "20px 20px" }}
        />

        <div className="relative z-10 flex h-full flex-col px-10 py-9">
          <Link href="/" aria-label="Syntra home" className="flex w-fit items-center gap-2.5">
            <BrandTile size={36} />
            <span className="text-[18px] font-bold tracking-head">Syntra</span>
          </Link>

          {/* workspace context */}
          <div className="mt-9 flex w-fit items-center gap-2.5 rounded-full bg-tile/70 py-1.5 pl-1.5 pr-3.5 ring-1 ring-inset ring-hairline">
            <WorkspaceGlyph name="Acme Product" size={28} />
            <span className="text-[12px] font-semibold text-content-2">Acme Product · 6 people</span>
          </div>

          {/* the thread: one meeting's life, not a pile of cards */}
          <div className="relative my-auto py-9" aria-hidden>
            <div className="absolute bottom-2 left-[17px] top-2 w-px bg-hairline-strong" />
            <div className="flex flex-col gap-6">
              {/* live, with the join request folded into it -- the one Electric Violet moment here */}
              <ThreadRow dot="signal">
                <div className="flex min-w-0 flex-1 items-center gap-3 rounded-2xl bg-tile/60 p-3 ring-1 ring-inset ring-hairline">
                  <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-signal text-signal-on">
                    <Video className="h-4 w-4" strokeWidth={1.9} />
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="flex items-center gap-1.5 text-[13px] font-bold text-content">
                      <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-danger" /> Design review
                    </p>
                    <p className="truncate text-[11.5px] text-content-3">Maya Chen requesting to join · 6 invited</p>
                  </div>
                  <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-brand text-brand-on">
                    <Check className="h-3.5 w-3.5" strokeWidth={2.4} />
                  </span>
                </div>
              </ThreadRow>

              {/* decision */}
              <ThreadRow dot="mint">
                <div className="min-w-0 flex-1 rounded-2xl bg-tile/60 p-3 ring-1 ring-inset ring-hairline">
                  <p className="flex items-center gap-1.5 text-[11px] font-semibold text-content-3">
                    <Gavel className="h-3 w-3" strokeWidth={1.9} /> Decision captured
                  </p>
                  <p className="mt-1.5 rounded-xl bg-gold px-3 py-2 text-[12.5px] font-semibold leading-snug text-gold-on">
                    Ship the new onboarding to all teams on Monday.
                  </p>
                </div>
              </ThreadRow>

              {/* recording */}
              <ThreadRow dot="mint">
                <div className="flex min-w-0 flex-1 items-center gap-3 rounded-2xl bg-tile/60 p-3 ring-1 ring-inset ring-hairline">
                  <span className="relative grid h-10 w-14 shrink-0 place-items-center overflow-hidden rounded-lg bg-sunken ring-1 ring-inset ring-hairline">
                    <Clapperboard className="h-4 w-4 text-content-3" strokeWidth={1.8} />
                    <span className="absolute bottom-0.5 right-0.5 rounded bg-canvas/85 px-1 font-mono text-[8.5px] text-content-2">24:10</span>
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[13px] font-bold text-content">Recording ready</p>
                    <p className="truncate text-[11.5px] text-content-3">Design review · processed automatically</p>
                  </div>
                </div>
              </ThreadRow>

              {/* follow-up */}
              <ThreadRow dot="mint">
                <div className="flex min-w-0 flex-1 items-center gap-3 rounded-2xl bg-tile/60 p-3 ring-1 ring-inset ring-hairline">
                  <span className="h-[18px] w-[18px] shrink-0 rounded-md ring-[1.5px] ring-inset ring-content-3" />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[13px] font-semibold text-content">Update the onboarding checklist</p>
                    <p className="truncate text-[11.5px] text-content-3">Assigned to Priya · due Monday</p>
                  </div>
                </div>
              </ThreadRow>
            </div>
          </div>

          <div>
            <h2 className="max-w-[26rem] text-[28px] font-bold leading-[1.15] tracking-head">Meetings that leave something behind.</h2>
            <p className="mt-2.5 max-w-[24rem] text-[13.5px] leading-relaxed text-content-2">Recordings, decisions and follow-ups, captured automatically -- not typed up after.</p>
          </div>
        </div>
      </aside>

      <main className="relative flex flex-col items-center justify-center gap-6 px-4 py-14 sm:py-16">
        <Link href="/" className="absolute left-4 top-4 flex h-10 items-center gap-1.5 rounded-full px-4 text-[13px] font-semibold text-content-2 ring-1 ring-inset ring-hairline transition-colors hover:text-content sm:left-6 sm:top-6">
          <ArrowLeft className="h-3.5 w-3.5" aria-hidden /> Back
        </Link>

        {/* phones & tablets: identity plus one artifact, standing in for the full thread */}
        <div className="flex w-full max-w-[420px] flex-col items-center gap-5 pt-12 text-center lg:hidden">
          <Link href="/" aria-label="Syntra home" className="flex items-center gap-2.5">
            <BrandTile size={34} />
            <span className="text-[17px] font-bold tracking-head">Syntra</span>
          </Link>
          <p className="max-w-[19rem] text-[13px] leading-relaxed text-content-2">Recordings, decisions and follow-ups, captured automatically.</p>
          <div className="w-full rounded-2xl bg-tile/60 p-3 text-left ring-1 ring-inset ring-hairline">
            <p className="flex items-center gap-1.5 text-[11px] font-semibold text-content-3">
              <Gavel className="h-3 w-3" strokeWidth={1.9} /> Decision captured
            </p>
            <p className="mt-1.5 rounded-xl bg-gold px-3 py-2 text-[12.5px] font-semibold leading-snug text-gold-on">Ship the new onboarding to all teams on Monday.</p>
          </div>
        </div>

        {/* the form shell -- the brand mark overlaps its corner instead of sitting above it */}
        <div className="relative w-full max-w-[420px]">
          <span aria-hidden className="absolute -left-3.5 -top-3.5 z-10 grid h-11 w-11 place-items-center rounded-2xl bg-brand text-brand-on ring-[3px] ring-canvas">
            <DotMark size={20} />
          </span>
          {children}
        </div>
      </main>
    </div>
  );
}

function ThreadRow({ dot, children }: { dot: "signal" | "mint"; children: React.ReactNode }) {
  return (
    <div className="relative flex items-center gap-4">
      <span className={dot === "signal" ? "relative z-10 ml-3 h-2.5 w-2.5 shrink-0 rounded-full bg-signal ring-[3px] ring-sheet" : "relative z-10 ml-3 h-2.5 w-2.5 shrink-0 rounded-full bg-brand ring-[3px] ring-sheet"} />
      {children}
    </div>
  );
}
