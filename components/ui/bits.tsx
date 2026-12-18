import * as React from "react"

import { cn } from "@/lib/utils"

/** Loading placeholder: a flat raised tile with a slow breathing tone. */
export function Skeleton({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return <div aria-hidden className={cn("animate-pulse rounded-xl bg-tile", className)} {...props} />
}

/** Keyboard key. */
export function Kbd({ className, ...props }: React.HTMLAttributes<HTMLElement>) {
  return (
    <kbd
      className={cn(
        "inline-flex h-5 min-w-5 items-center justify-center rounded-md border border-hairline-strong bg-sunken px-1 font-mono text-[10px] font-medium text-content-3",
        className
      )}
      {...props}
    />
  )
}

/**
 * Panel: the floating surface everything sits on. Rounded 22px, a hairline
 * edge and a faint top highlight so it reads as lifted off the floor.
 */
export const Panel = React.forwardRef<HTMLElement, React.HTMLAttributes<HTMLElement> & { as?: "section" | "div" | "aside" | "article" }>(
  ({ className, as: Tag = "section", ...props }, ref) => (
    <Tag
      ref={ref as never}
      className={cn(
        "relative rounded-panel border border-hairline bg-sheet ",
        className
      )}
      {...props}
    />
  )
)
Panel.displayName = "Panel"

/** Panel header: optional round icon badge, title + subtitle, actions on the right. */
export function PanelHeader({
  icon,
  title,
  subtitle,
  actions,
  className,
}: {
  icon?: React.ReactNode
  title: React.ReactNode
  subtitle?: React.ReactNode
  actions?: React.ReactNode
  className?: string
}) {
  return (
    <header className={cn("flex items-center gap-3 px-5 pb-3 pt-5", className)}>
      {icon && (
        <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-content text-canvas [&_svg]:h-[18px] [&_svg]:w-[18px]">
          {icon}
        </span>
      )}
      <div className="min-w-0 flex-1">
        <h2 className="truncate text-[15px] font-semibold tracking-head text-content">{title}</h2>
        {subtitle && <p className="truncate text-[12px] text-content-3">{subtitle}</p>}
      </div>
      {actions && <div className="flex shrink-0 items-center gap-1.5">{actions}</div>}
    </header>
  )
}

/** Page header: compact title + supporting line, actions on the right. */
export function PageHeader({
  eyebrow,
  title,
  subtitle,
  actions,
  className,
}: {
  eyebrow?: React.ReactNode
  title: React.ReactNode
  subtitle?: React.ReactNode
  actions?: React.ReactNode
  className?: string
}) {
  return (
    <header className={cn("flex flex-wrap items-end justify-between gap-4", className)}>
      <div className="min-w-0">
        {/* Neutral text -- Electric Violet is too dark to read reliably as small text on a dark surface; any colour here is carried by a status dot, not the label. */}
        {eyebrow && <div data-enter className="mb-1.5 flex items-center gap-1.5 font-mono text-[11.5px] font-medium text-content-2">{eyebrow}</div>}
        <h1 data-enter className="truncate text-[26px] font-bold leading-tight tracking-head text-content sm:text-[28px]">
          {title}
        </h1>
        {subtitle && (
          <p data-enter className="mt-1 text-[13.5px] text-content-2">
            {subtitle}
          </p>
        )}
      </div>
      {actions && (
        <div data-enter className="flex flex-wrap items-center gap-2">
          {actions}
        </div>
      )}
    </header>
  )
}

/** Small rounded chip for tags, status and counts. */
export function Pill({
  tone = "neutral",
  children,
  className,
}: {
  tone?: "neutral" | "brand" | "signal" | "gold" | "mint" | "live" | "ok" | "warn" | "muted"
  children: React.ReactNode
  className?: string
}) {
  const tones = {
    neutral: "bg-tile text-content-2 ring-1 ring-inset ring-hairline",
    // Soft Violet tint with neutral text -- the one "highlighted" pill. signal and mint are kept as aliases so every older call site lands on it.
    brand: "bg-brand/15 text-content ring-1 ring-inset ring-brand/25",
    signal: "bg-brand/15 text-content ring-1 ring-inset ring-brand/25",
    gold: "bg-gold/20 text-gold",
    mint: "bg-brand/15 text-content ring-1 ring-inset ring-brand/25",
    live: "bg-danger/15 text-danger",
    ok: "bg-ok/15 text-ok",
    warn: "bg-warn/15 text-warn",
    muted: "bg-content/[0.05] text-content-3",
  }[tone]
  return (
    <span className={cn("inline-flex h-6 shrink-0 items-center gap-1.5 rounded-full px-2.5 text-[11.5px] font-semibold", tones, className)}>
      {children}
    </span>
  )
}

// Avatar fills: deep, saturated tones that sit well on dark and light.
const avatarTones = [
  "bg-brand text-brand-on",
  "bg-[#5E7F4E] text-white",
  "bg-[#A97A2E] text-white",
  "bg-[#B65A45] text-white",
  "bg-[#4F6A86] text-white",
  "bg-[#7A5C43] text-white",
  "bg-[#9C5B7A] text-white",
]

function hash(s: string) {
  let h = 0
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0
  return Math.abs(h)
}

export function initials(name: string) {
  const parts = name.trim().split(/\s+/).filter(Boolean)
  if (parts.length === 0) return "?"
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase()
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase()
}

/** Initials avatar with a per-person colour; a real image wins when present. Optional presence dot. */
export function Avatar({
  name,
  src,
  size = 28,
  className,
  presence,
}: {
  name: string
  src?: string | null
  size?: number
  className?: string
  presence?: "online" | "away" | null
}) {
  const tone = avatarTones[hash(name) % avatarTones.length]
  return (
    <span
      className={cn("relative inline-grid shrink-0 select-none place-items-center rounded-full font-semibold", tone, className)}
      style={{ width: size, height: size, fontSize: Math.max(9, Math.round(size * 0.36)) }}
      aria-hidden
    >
      {initials(name)}
      {src && (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={src} alt="" className="absolute inset-0 h-full w-full rounded-full object-cover" />
      )}
      {presence && (
        <span
          className={cn(
            "absolute -bottom-0.5 -right-0.5 rounded-full ring-2 ring-sheet",
            presence === "online" ? "bg-ok" : "bg-warn"
          )}
          style={{ width: Math.max(8, size * 0.28), height: Math.max(8, size * 0.28) }}
        />
      )}
    </span>
  )
}

/** Overlapping avatars with a +N tail. */
export function AvatarStack({ people, max = 4, size = 28 }: { people: { name: string; image?: string | null }[]; max?: number; size?: number }) {
  const shown = people.slice(0, max)
  const rest = people.length - shown.length
  return (
    <span className="flex items-center -space-x-2">
      {shown.map((p, i) => (
        <Avatar key={i} name={p.name} src={p.image} size={size} className="ring-2 ring-sheet" />
      ))}
      {rest > 0 && (
        <span
          className="grid place-items-center rounded-full bg-tile text-[10.5px] font-semibold text-content-2 ring-2 ring-sheet"
          style={{ width: size, height: size }}
        >
          +{rest}
        </span>
      )}
    </span>
  )
}

/** Small status word with a leading dot. Red is reserved for live. */
export function StatusDot({
  tone,
  children,
  className,
}: {
  tone: "live" | "signal" | "ok" | "muted" | "warn"
  children: React.ReactNode
  className?: string
}) {
  const dot = {
    live: "bg-danger animate-pulse-live",
    signal: "bg-brand",
    ok: "bg-ok",
    muted: "bg-content-3",
    warn: "bg-warn",
  }[tone]
  const text = tone === "live" ? "text-danger" : "text-content-2"
  return (
    <span className={cn("inline-flex items-center gap-1.5 text-[12px] font-semibold", text, className)}>
      <span className={cn("h-1.5 w-1.5 shrink-0 rounded-full", dot)} />
      {children}
    </span>
  )
}

/** Empty state: a ringed icon, a line of copy and optional actions -- compact, never a whole page of air. */
export function Empty({
  icon,
  title,
  body,
  actions,
  className,
}: {
  icon: React.ReactNode
  title: string
  body?: string
  actions?: React.ReactNode
  className?: string
}) {
  return (
    <div className={cn("flex flex-col items-center px-6 py-10 text-center", className)}>
      <span className="grid h-12 w-12 place-items-center rounded-full bg-tile text-content-2 ring-1 ring-inset ring-hairline [&_svg]:h-5 [&_svg]:w-5">
        {icon}
      </span>
      <p className="mt-4 text-[14px] font-semibold text-content">{title}</p>
      {body && <p className="mt-1 max-w-[22rem] text-[12.5px] leading-relaxed text-content-3">{body}</p>}
      {actions && <div className="mt-4 flex flex-wrap justify-center gap-2">{actions}</div>}
    </div>
  )
}

/** Workspace "logo": a Soft Violet-tinted square with the initial -- one brand tone for every workspace, told apart by the letter, not by an unrelated hue. */
export function WorkspaceGlyph({ name, size = 32 }: { name: string; size?: number }) {
  return (
    <span
      className="grid shrink-0 place-items-center rounded-[10px] bg-brand/20 font-bold text-content ring-1 ring-inset ring-brand/30"
      style={{ width: size, height: size, fontSize: size * 0.42 }}
      aria-hidden
    >
      {name.trim().charAt(0).toUpperCase() || "P"}
    </span>
  );
}

