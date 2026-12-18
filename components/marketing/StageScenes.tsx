import { CalendarClock, Clapperboard, Gavel, ListChecks, Users, Video } from "lucide-react";

import { Avatar, Pill, WorkspaceGlyph } from "@/components/ui/bits";
import { cn } from "@/lib/utils";

import ProductShowcase from "./ProductShowcase";

/**
 * The six bento modules. Each gets its own visual treatment -- an embedded
 * interface, a mini calendar, a thumbnail, a tonal chip, task rows, workspace
 * glyphs -- instead of a repeated icon-and-heading layout.
 */

function Card({ className, children }: { className?: string; children: React.ReactNode }) {
  return <div className={cn("flex flex-col rounded-[22px] border border-hairline bg-sheet p-5", className)}>{children}</div>;
}

function Kicker({ icon, children }: { icon: React.ReactNode; children: React.ReactNode }) {
  return (
    <p className="flex items-center gap-2 text-[13px] font-bold text-content">
      <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-tile text-content-2 ring-1 ring-inset ring-hairline [&_svg]:h-[14px] [&_svg]:w-[14px]">{icon}</span>
      {children}
    </p>
  );
}

export function VideoMeetingsScene({ className }: { className?: string }) {
  return (
    <Card className={className}>
      <Kicker icon={<Video strokeWidth={1.9} />}>Video meetings</Kicker>
      <p className="mt-1.5 max-w-[34ch] text-[13px] leading-relaxed text-content-2">Instant rooms or scheduled calls, with the controls, participants and recording state you'd expect in the room itself.</p>
      <ProductShowcase decision={false} className="mt-4" />
    </Card>
  );
}

const week = ["M", "T", "W", "T", "F", "S", "S"];

export function SchedulingScene({ className }: { className?: string }) {
  return (
    <Card className={className}>
      <Kicker icon={<CalendarClock strokeWidth={1.9} />}>Scheduling</Kicker>
      <p className="mt-1.5 text-[13px] leading-relaxed text-content-2">Pick a day and time; everyone gets the same link.</p>
      <div className="mt-4 grid grid-cols-7 gap-1">
        {week.map((d, i) => (
          <div key={i} className={cn("flex flex-col items-center gap-1 rounded-xl py-1.5", i === 2 ? "bg-brand text-brand-on" : "text-content-3")}>
            <span className="text-[9px] font-semibold">{d}</span>
            <span className="text-[11.5px] font-bold">{10 + i}</span>
          </div>
        ))}
      </div>
      <div className="mt-3 flex items-center gap-2 rounded-xl bg-tile/70 px-3 py-2 ring-1 ring-inset ring-hairline">
        <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-brand" />
        <span className="min-w-0 flex-1 truncate text-[12px] font-semibold text-content">Design review</span>
        <span className="shrink-0 font-mono text-[11px] text-content-3">10:30</span>
      </div>
    </Card>
  );
}

export function RecordingsScene({ className }: { className?: string }) {
  return (
    <Card className={className}>
      <Kicker icon={<Clapperboard strokeWidth={1.9} />}>Recordings</Kicker>
      <p className="mt-1.5 text-[13px] leading-relaxed text-content-2">Every meeting is ready to revisit, not lost the moment the call ends.</p>
      <div className="mt-4 flex items-center gap-3 rounded-xl bg-tile/70 p-2.5 ring-1 ring-inset ring-hairline">
        <span className="relative grid h-11 w-16 shrink-0 place-items-center overflow-hidden rounded-lg bg-sunken ring-1 ring-inset ring-hairline">
          <Clapperboard className="h-4 w-4 text-content-3" strokeWidth={1.8} />
          <span className="absolute bottom-1 right-1 rounded bg-canvas/80 px-1 font-mono text-[9px] text-content-2">24:10</span>
        </span>
        <div className="min-w-0 flex-1">
          <p className="truncate text-[13px] font-bold text-content">Design review</p>
          <p className="truncate text-[11.5px] text-content-3">Processed automatically</p>
        </div>
      </div>
    </Card>
  );
}

export function DecisionsScene({ className }: { className?: string }) {
  return (
    <Card className={className}>
      <Kicker icon={<Gavel strokeWidth={1.9} />}>Notes &amp; decisions</Kicker>
      <p className="mt-1.5 text-[13px] leading-relaxed text-content-2">What got decided, kept where the rest of the meeting lives.</p>
      <div className="mt-4 rounded-xl bg-gold px-3.5 py-3 text-[13px] font-semibold leading-snug text-gold-on">Ship the new onboarding to all teams on Monday.</div>
    </Card>
  );
}

const tasks = [
  { title: "Update the onboarding checklist", who: "Priya", tone: "warn" as const, due: "Monday" },
  { title: "Share the recording with design", who: "You", tone: "neutral" as const, due: "Today" },
];

export function TasksScene({ className }: { className?: string }) {
  return (
    <Card className={className}>
      <Kicker icon={<ListChecks strokeWidth={1.9} />}>Tasks &amp; follow-ups</Kicker>
      <p className="mt-1.5 text-[13px] leading-relaxed text-content-2">Discussions turn into work someone owns, with a date attached.</p>
      <ul className="mt-4 flex flex-col gap-2">
        {tasks.map((t) => (
          <li key={t.title} className="flex items-center gap-2.5 rounded-xl bg-tile/70 px-3 py-2.5 ring-1 ring-inset ring-hairline">
            <span className="h-[15px] w-[15px] shrink-0 rounded-[5px] ring-[1.5px] ring-inset ring-content-3" aria-hidden />
            <span className="min-w-0 flex-1 truncate text-[12.5px] font-semibold text-content">{t.title}</span>
            <Pill tone={t.tone} className="shrink-0">
              {t.due}
            </Pill>
          </li>
        ))}
      </ul>
    </Card>
  );
}

export function WorkspacesScene({ className }: { className?: string }) {
  return (
    <Card className={className}>
      <Kicker icon={<Users strokeWidth={1.9} />}>Workspaces</Kicker>
      <p className="mt-1.5 max-w-[42ch] text-[13px] leading-relaxed text-content-2">A personal space for your own meetings, and shared workspaces for every team that needs its own history.</p>
      <div className="mt-4 flex items-center gap-2">
        <WorkspaceGlyph name="Acme Product" size={34} />
        <WorkspaceGlyph name="Design Team" size={34} />
        <WorkspaceGlyph name="Personal" size={34} />
        <span className="flex h-[34px] items-center rounded-[10px] bg-tile px-2.5 text-[11.5px] font-semibold text-content-3 ring-1 ring-inset ring-hairline">+ you</span>
        <span className="ml-auto flex items-center gap-2 text-[11.5px] font-semibold text-content-3">
          <Avatar name="Maya Chen" size={22} /> 6 people
        </span>
      </div>
    </Card>
  );
}
