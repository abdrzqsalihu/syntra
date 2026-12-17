import { cn } from "@/lib/utils";

// The Syntra mark redrawn as vector so it takes the surface's ink: four linked
// pairs (a voice and its reply) turning around a centre. Rotationally
// symmetric, so one pair is drawn and rotated three times.
const PAIRS = [0, 1, 2, 3];

export function DotMark({
  size = 20,
  animated = false,
  className,
  label,
}: {
  size?: number;
  animated?: boolean;
  className?: string;
  label?: string;
}) {
  return (
    <svg
      viewBox="0 0 32 32"
      width={size}
      height={size}
      className={cn("shrink-0", className)}
      role={label ? "img" : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
    >
      {PAIRS.map((i) => (
        // Animated, the pairs breathe in turn; this is the app's only loader.
        <g
          key={i}
          className={animated ? "animate-wait-dot" : undefined}
          style={animated ? { animationDelay: `${i * 0.2}s`, transformOrigin: "16px 16px" } : undefined}
        >
          <g transform={`rotate(${i * 90} 16 16)`}>
            <line x1="10.1" y1="10.3" x2="4.6" y2="16" stroke="currentColor" strokeWidth="1.1" strokeLinecap="round" />
            <circle cx="10.1" cy="10.3" r="3.5" fill="currentColor" />
            <circle cx="4.6" cy="16" r="2.15" fill="currentColor" />
          </g>
        </g>
      ))}
    </svg>
  );
}

/** App tile: the mark on a Soft Violet rounded square -- the brand's identity colour, not an action colour. */
export function BrandTile({ size = 36, className }: { size?: number; className?: string }) {
  return (
    <span
      className={cn("grid shrink-0 place-items-center rounded-[30%] bg-brand text-brand-on", className)}
      style={{ width: size, height: size }}
    >
      <DotMark size={Math.round(size * 0.62)} />
    </span>
  );
}

/** Tile plus the name, set in the UI face. */
export function Wordmark({ className, size = 32 }: { className?: string; size?: number }) {
  return (
    <span className={cn("inline-flex items-center gap-2.5 text-content", className)}>
      <BrandTile size={size} />
      <span className="text-[19px] font-bold leading-none tracking-head">Syntra</span>
    </span>
  );
}
