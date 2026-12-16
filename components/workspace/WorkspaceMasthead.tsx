"use client";

import { LayoutGrid, Settings, Users } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useLayoutEffect, useRef } from "react";

import { WorkspaceGlyph } from "@/components/ui/bits";
import { SyncWorkspaceContext, useShell } from "@/components/shell/ShellProvider";
import { Panel, Pill } from "@/components/ui/bits";
import { Button } from "@/components/ui/button";
import { dur, ease, gsap, prefersReducedMotion } from "@/lib/motion";
import { cn } from "@/lib/utils";

/** Kept for older imports: two-letter mark for a workspace. */
export function volumeMark(name: string) {
  const words = name.trim().split(/\s+/);
  return (words.length > 1 ? words[0][0] + words[1][0] : name.slice(0, 2)).toUpperCase();
}

/**
 * Workspace header: identity on the left (glyph, name, your role), the
 * workspace's own primary action on the right, and its three sections as
 * a segmented switch whose pill slides between them.
 */
export default function WorkspaceMasthead({ id, name, role }: { id: string; name: string; role: string }) {
  const pathname = usePathname() ?? "";
  const { startNow, starting } = useShell();
  const base = `/workspaces/${id}`;
  const tabs = [
    { href: base, label: "Overview", icon: LayoutGrid, active: pathname === base },
    { href: `${base}/members`, label: "Members", icon: Users, active: pathname.startsWith(`${base}/members`) },
    { href: `${base}/settings`, label: "Settings", icon: Settings, active: pathname.startsWith(`${base}/settings`) },
  ];
  const bar = useRef<HTMLDivElement>(null);
  const pill = useRef<HTMLSpanElement>(null);

  useLayoutEffect(() => {
    const a = bar.current?.querySelector<HTMLElement>('[data-active="true"]');
    if (!a || !pill.current) return;
    const to = { x: a.offsetLeft, width: a.offsetWidth };
    if (!pill.current.dataset.placed || prefersReducedMotion()) {
      pill.current.dataset.placed = "1";
      gsap.set(pill.current, to);
    } else gsap.to(pill.current, { ...to, duration: dur.md, ease: ease.move });
  }, [pathname]);

  return (
    <Panel className="tone-signal mb-5 overflow-hidden p-5 sm:p-6">
      <SyncWorkspaceContext id={id} />
      <div className="flex flex-wrap items-center gap-4">
        <WorkspaceGlyph name={name} size={56} />
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <h1 className="truncate text-[24px] font-bold leading-tight tracking-head text-content sm:text-[26px]">{name}</h1>
            <Pill tone="signal" className="capitalize">
              {role}
            </Pill>
          </div>
          <p className="mt-0.5 text-[13px] text-content-2">Shared meetings, decisions and recordings for everyone in {name}.</p>
        </div>
        <Button onClick={() => startNow(id)} disabled={starting}>
          {starting ? "Opening…" : "Meet now"}
        </Button>
      </div>
      <div ref={bar} className="relative mt-5 inline-flex rounded-full bg-sunken/80 p-1 ring-1 ring-inset ring-hairline" role="tablist">
        <span ref={pill} className="pointer-events-none absolute left-0 top-1 h-9 rounded-full bg-content" aria-hidden />
        {tabs.map((t) => (
          <Link
            key={t.href}
            href={t.href}
            data-active={t.active}
            aria-current={t.active ? "page" : undefined}
            className={cn("relative z-10 flex h-9 items-center gap-2 rounded-full px-4 text-[13px] font-bold transition-colors duration-300", t.active ? "text-canvas" : "text-content-2 hover:text-content")}
          >
            <t.icon className="h-4 w-4" strokeWidth={1.9} />
            {t.label}
          </Link>
        ))}
      </div>
    </Panel>
  );
}
