import { Gavel, Mic, MicOff, MonitorUp, PhoneOff, Users, Video } from "lucide-react";

import { Avatar } from "@/components/ui/bits";
import { cn } from "@/lib/utils";

/**
 * The one product visual the whole site is built around -- the real app's
 * own tokens and room chrome (title bar, participant tiles, control row),
 * not an illustration pretending to be software. Camera-off tiles show the
 * same large-initials avatar treatment the product itself uses, so nothing
 * here is invented.
 *
 * `decision` layers a captured-decision panel at the window's corner (used
 * in the hero); `companion` swaps in a different second panel for the
 * meeting-experience section, so the two showcases read as the same room
 * at two different moments, not two unrelated mockups.
 */
export default function ProductShowcase({
  className,
  decision = true,
  companion,
}: {
  className?: string;
  decision?: boolean;
  companion?: React.ReactNode;
}) {
  return (
    <div className={cn("relative", className)}>
      <div className="overflow-hidden rounded-[22px] border border-hairline bg-sheet">
        <div className="flex items-center justify-between gap-3 border-b border-hairline px-4 py-3">
          <div className="flex min-w-0 items-center gap-2">
            <span className="h-2 w-2 shrink-0 rounded-full bg-danger" aria-hidden />
            <span className="truncate text-[13px] font-bold text-content">Design review</span>
            <span className="hidden truncate font-mono text-[11px] text-content-3 sm:inline">syntra.app/m/k7f-2qm</span>
          </div>
          <span className="flex shrink-0 items-center gap-1.5 rounded-full bg-danger/15 px-2.5 py-1 text-[11px] font-bold tabular-nums text-danger">
            <span className="h-1.5 w-1.5 rounded-full bg-danger" aria-hidden /> REC 12:47
          </span>
        </div>

        <div className="grid aspect-[16/10] grid-cols-[2fr_1fr] grid-rows-3 gap-2 p-3">
          <Tile name="Amara Osei" speaking className="row-span-3" big />
          <Tile name="Daniel Kim" muted />
          <Tile name="Priya Shah" />
          <Tile name="You" />
        </div>

        <div className="flex items-center justify-center gap-2 border-t border-hairline px-3 py-3">
          <Key>
            <Mic />
          </Key>
          <Key>
            <Video />
          </Key>
          <Key>
            <MonitorUp />
          </Key>
          <Key active>
            <Users />
          </Key>
          <Key danger>
            <PhoneOff />
          </Key>
        </div>
      </div>

      {decision && (
        <div className="absolute -bottom-6 -left-6 hidden w-[224px] rounded-2xl border border-hairline bg-sheet p-3.5 sm:block">
          <p className="flex items-center gap-1.5 text-[11px] font-semibold text-content-3">
            <Gavel className="h-3 w-3" strokeWidth={1.9} /> Decision captured
          </p>
          <p className="mt-1.5 rounded-xl bg-gold px-3 py-2 text-[12px] font-semibold leading-snug text-gold-on">Ship the new onboarding to all teams on Monday.</p>
        </div>
      )}

      {companion}
    </div>
  );
}

function Tile({ name, speaking, muted, big, className }: { name: string; speaking?: boolean; muted?: boolean; big?: boolean; className?: string }) {
  return (
    <div className={cn("relative flex min-h-0 items-center justify-center overflow-hidden rounded-xl bg-tile ring-1 ring-inset ring-hairline", className)}>
      <Avatar name={name} size={big ? 64 : 34} />
      {muted && (
        <span className="absolute right-2 top-2 grid h-6 w-6 place-items-center rounded-full bg-canvas/75 text-content-2">
          <MicOff className="h-3 w-3" strokeWidth={2} />
        </span>
      )}
      <span className="absolute bottom-2 left-2 rounded-md bg-canvas/75 px-1.5 py-0.5 text-[10.5px] font-semibold text-content">{name}</span>
      {speaking && <span className="pointer-events-none absolute inset-0 rounded-xl ring-2 ring-inset ring-signal" aria-hidden />}
    </div>
  );
}

/** Looks exactly like the room's IconButton -- rendered inert, since nothing here is a working control. */
function Key({ children, active, danger }: { children: React.ReactNode; active?: boolean; danger?: boolean }) {
  return (
    <span
      aria-hidden
      className={cn(
        "grid h-9 w-9 shrink-0 place-items-center rounded-full ring-1 ring-inset [&_svg]:h-4 [&_svg]:w-4",
        danger ? "bg-danger text-white ring-danger" : active ? "bg-signal text-signal-on ring-signal" : "text-content-2 ring-hairline-strong"
      )}
    >
      {children}
    </span>
  );
}
