"use client";

import {
  Bell,
  CalendarDays,
  ChevronsUpDown,
  Clapperboard,
  DoorOpen,
  LayoutGrid,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  Search,
  Settings,
  SquareUser,
  Sun,
  Users,
  Zap,
} from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";

import { BrandTile } from "@/components/brand/DotMark";
import AccountNotice from "@/components/shell/AccountNotice";
import { Avatar, Kbd, WorkspaceGlyph } from "@/components/ui/bits";
import { Hint } from "@/components/ui/tooltip";
import { dur, ease, gsap, prefersReducedMotion } from "@/lib/motion";
import { sweepTheme } from "@/lib/themeSweep";
import { cn } from "@/lib/utils";

import MessageAlerts from "./MessageAlerts";
import NotificationPopover, { useUnreadCount } from "./NotificationPopover";
import { AccountMenu, ContextSwitcher, NewMeetingMenu, useDisplayName } from "./ShellParts";
import { useShell } from "./ShellProvider";
import { useTheme } from "./theme";
import { useWorkspaceShift } from "./useWorkspaceShift";

type NavItem = { href: string; label: string; icon: typeof LayoutGrid; match: (p: string) => boolean; badge?: ReactNode };

const RAIL = 76;
const FULL = 272;
const COLLAPSE_KEY = "syntra-rail";

export { WorkspaceGlyph };

/** Moves a highlight pill to the child carrying data-active="true". */
function useActivePill(box: React.RefObject<HTMLElement | null>, pill: React.RefObject<HTMLElement | null>, deps: unknown[]) {
  useLayoutEffect(() => {
    const b = box.current;
    const p = pill.current;
    if (!b || !p) return;
    const a = b.querySelector<HTMLElement>('[data-active="true"]');
    if (!a) {
      gsap.to(p, { autoAlpha: 0, duration: dur.xs });
      return;
    }
    // Measured against the list itself: offsetTop is relative to the nearest
    // positioned ancestor, which for the workspace links is their own nav, so
    // it would place the pill at the top of the list (over the section label).
    const br = b.getBoundingClientRect();
    const ar = a.getBoundingClientRect();
    const to = { y: ar.top - br.top, height: ar.height, autoAlpha: 1 };
    if (!p.dataset.placed || prefersReducedMotion()) {
      p.dataset.placed = "1";
      gsap.set(p, to);
    } else gsap.to(p, { ...to, duration: dur.md, ease: ease.move });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
}

function NavRow({ item, active, collapsed }: { item: NavItem; active: boolean; collapsed: boolean }) {
  const Icon = item.icon;
  const row = (
    <Link
      href={item.href}
      data-active={active}
      aria-current={active ? "page" : undefined}
      aria-label={collapsed ? item.label : undefined}
      className={cn(
        "group relative z-10 flex h-10 items-center gap-3 rounded-xl text-[13.5px] font-semibold transition-colors duration-200",
        collapsed ? "mx-auto w-11 justify-center" : "px-3",
        active ? "text-content" : "text-content-2 hover:text-content"
      )}
    >
      <Icon className={cn("h-[18px] w-[18px] shrink-0 transition-colors", active ? "text-brand" : "text-content-2 group-hover:text-content")} strokeWidth={1.8} />
      {!collapsed && <span className="min-w-0 flex-1 truncate">{item.label}</span>}
      {!collapsed && item.badge}
      {collapsed && item.badge ? <span className="absolute right-1.5 top-1.5 h-2 w-2 rounded-full bg-brand ring-2 ring-sheet" /> : null}
    </Link>
  );
  return collapsed ? (
    <Hint label={item.label} side="right">
      {row}
    </Hint>
  ) : (
    row
  );
}

function SectionLabel({ children, collapsed }: { children: ReactNode; collapsed: boolean }) {
  if (collapsed) return <div className="mx-auto my-3 h-px w-8 bg-hairline" />;
  return <p className="mb-1 mt-5 truncate px-3 text-[11px] font-semibold uppercase tracking-[0.06em] text-content-3">{children}</p>;
}

/**
 * The sidebar: a floating panel that is always dark -- in the Light theme it
 * becomes a charcoal island beside the bright workspace. Workspace at the
 * top, quick actions, the primary "New meeting" action, sectioned nav with
 * live counts, the workspace tree, a ⌘1–9 workspace list, and you at the
 * foot. Folds to a rail of round icons; "[" toggles.
 */
function Sidebar() {
  const pathname = usePathname() ?? "";
  const router = useRouter();
  const { workspace, workspaces, stats, openPalette, switchWorkspace } = useShell();
  const { user, name } = useDisplayName();
  const [collapsed, setCollapsed] = useState(false);
  const aside = useRef<HTMLElement>(null);
  const navBox = useRef<HTMLDivElement>(null);
  const pill = useRef<HTMLSpanElement>(null);

  useLayoutEffect(() => {
    let saved = false;
    try {
      saved = localStorage.getItem(COLLAPSE_KEY) === "1";
    } catch {}
    setCollapsed(saved);
    gsap.set(aside.current, { width: saved ? RAIL : FULL });
  }, []);

  const toggle = useCallback(() => {
    setCollapsed((was) => {
      const next = !was;
      try {
        if (next) localStorage.setItem(COLLAPSE_KEY, "1");
        else localStorage.removeItem(COLLAPSE_KEY);
      } catch {}
      if (prefersReducedMotion()) gsap.set(aside.current, { width: next ? RAIL : FULL });
      else {
        gsap.to(aside.current, { width: next ? RAIL : FULL, duration: dur.md, ease: ease.move });
        // Labels fade back in once there's room for them.
        if (!next) gsap.fromTo(aside.current!.querySelectorAll("[data-label]"), { autoAlpha: 0, x: -6 }, { autoAlpha: 1, x: 0, duration: dur.md, stagger: 0.015, delay: 0.12, ease: ease.enter });
      }
      return next;
    });
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return;
      if (e.key === "[" && !e.metaKey && !e.ctrlKey && !e.altKey) {
        e.preventDefault();
        toggle();
      }
      // ⌘1–9 jump between workspaces.
      if ((e.metaKey || e.ctrlKey) && /^[1-9]$/.test(e.key)) {
        const w = workspaces[Number(e.key) - 1];
        if (!w) return;
        e.preventDefault();
        switchWorkspace(w.id);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [toggle, workspaces, switchWorkspace]);

  const count = (n: number, tone: "signal" | "live" = "signal") =>
    n > 0 ? (
      <span data-label className={cn("grid h-5 min-w-5 place-items-center rounded-full px-1.5 text-[10.5px] font-bold", tone === "live" ? "bg-danger text-white" : "bg-brand/20 text-content ring-1 ring-inset ring-brand/30")}>
        {tone === "live" ? "Live" : n}
      </span>
    ) : undefined;

  const main: NavItem[] = [
    { href: "/dashboard", label: "Dashboard", icon: LayoutGrid, match: (p) => p === "/dashboard" },
    {
      href: "/meetings",
      label: "Meetings",
      icon: CalendarDays,
      match: (p) => p.startsWith("/meetings") || p === "/upcoming" || p === "/previous",
      badge: stats.live > 0 ? count(1, "live") : count(stats.upcoming),
    },
    { href: "/recordings", label: "Recordings", icon: Clapperboard, match: (p) => p.startsWith("/recordings") },
    { href: "/personal-room", label: "Your room", icon: DoorOpen, match: (p) => p.startsWith("/personal-room") },
  ];
  const ws = workspace ? `/workspaces/${workspace.id}` : null;
  const wsNav: NavItem[] = ws
    ? [
        { href: ws, label: "Overview", icon: Zap, match: (p) => p === ws || p.startsWith(`${ws}/meetings`) },
        { href: `${ws}/members`, label: "Members", icon: Users, match: (p) => p.startsWith(`${ws}/members`) },
        { href: `${ws}/settings`, label: "Settings", icon: Settings, match: (p) => p.startsWith(`${ws}/settings`) },
      ]
    : [];

  useActivePill(navBox, pill, [pathname, collapsed, ws]);

  return (
    <aside
      ref={aside}
      style={{ width: FULL }}
      className="surface-dark sticky top-3 hidden h-[calc(100dvh-24px)] shrink-0 flex-col overflow-hidden rounded-panel border border-hairline bg-sheet text-content lg:flex"
      aria-label="Primary"
    >
      {/* brand */}
      <div className={cn("flex h-[68px] shrink-0 items-center", collapsed ? "justify-center" : "justify-between px-4")}>
        <Link href="/dashboard" className="flex items-center gap-2.5" aria-label="Syntra">
          <BrandTile size={34} />
          {!collapsed && (
            <span data-label className="text-[18px] font-bold tracking-head">
              Syntra
            </span>
          )}
        </Link>
        {!collapsed && (
          <Hint label="Collapse" keys="[" side="right">
            <button onClick={toggle} className="grid h-8 w-8 place-items-center rounded-lg text-content-3 hover:bg-content/[0.06] hover:text-content" aria-label="Collapse sidebar">
              <PanelLeftClose className="h-[17px] w-[17px]" strokeWidth={1.7} />
            </button>
          </Hint>
        )}
      </div>

      <div className={cn("flex min-h-0 flex-1 flex-col overflow-y-auto overflow-x-hidden pb-3", collapsed ? "px-2" : "px-3")}>
        {collapsed && (
          <Hint label="Expand" keys="[" side="right">
            <button onClick={toggle} className="mx-auto mb-2 grid h-9 w-9 place-items-center rounded-lg text-content-3 hover:bg-content/[0.06] hover:text-content" aria-label="Expand sidebar">
              <PanelLeftOpen className="h-[17px] w-[17px]" strokeWidth={1.7} />
            </button>
          </Hint>
        )}

        {/* workspace card */}
        <ContextSwitcher
          side="right"
          trigger={
            <button
              className={cn(
                "flex shrink-0 items-center gap-3 rounded-2xl bg-tile text-left ring-1 ring-inset ring-hairline transition-colors hover:ring-hairline-strong",
                collapsed ? "mx-auto h-12 w-12 justify-center" : "p-2.5"
              )}
              aria-label={`Working in ${workspace?.name ?? "Personal"}. Switch workspace`}
            >
              <WorkspaceGlyph name={workspace?.name ?? name} size={collapsed ? 30 : 34} />
              {!collapsed && (
                <>
                  <span data-label key={workspace?.id ?? "personal"} className="ws-swap min-w-0 flex-1">
                    <span className="block truncate text-[13.5px] font-bold">{workspace?.name ?? "Personal"}</span>
                    <span className="block truncate text-[11.5px] text-content-3">{workspace ? `${workspace.role[0].toUpperCase()}${workspace.role.slice(1)} · workspace` : "Your own meetings"}</span>
                  </span>
                  <ChevronsUpDown data-label className="h-4 w-4 shrink-0 text-content-3" />
                </>
              )}
            </button>
          }
        />

        {/* quick actions */}
        {!collapsed ? (
          <div data-label className="mt-3 flex shrink-0 gap-2">
            <button onClick={openPalette} className="flex h-10 flex-1 items-center gap-2 rounded-xl bg-sunken px-3 text-[12.5px] font-semibold text-content-2 ring-1 ring-inset ring-hairline transition-colors hover:text-content hover:ring-hairline-strong">
              <Zap className="h-4 w-4 text-content-2" strokeWidth={1.8} />
              Quick actions
              <Kbd className="ml-auto">⌘K</Kbd>
            </button>
            <Hint label="Search" keys="/" side="bottom">
              <button onClick={openPalette} className="grid h-10 w-10 place-items-center rounded-xl bg-sunken text-content-3 ring-1 ring-inset ring-hairline transition-colors hover:text-content hover:ring-hairline-strong" aria-label="Search">
                <Search className="h-4 w-4" strokeWidth={1.8} />
              </button>
            </Hint>
          </div>
        ) : (
          <Hint label="Quick actions" keys="⌘K" side="right">
            <button onClick={openPalette} className="mx-auto mt-2 grid h-11 w-11 place-items-center rounded-full text-content-3 ring-1 ring-inset ring-hairline hover:text-content" aria-label="Quick actions">
              <Search className="h-[17px] w-[17px]" strokeWidth={1.8} />
            </button>
          </Hint>
        )}

        {/* primary action -- Electric Violet, the same primary-action language as every Start/Join/Schedule button */}
        <NewMeetingMenu
          side="right"
          trigger={
            collapsed ? (
              <button className="mx-auto mt-2 grid h-11 w-11 shrink-0 place-items-center rounded-full bg-signal text-signal-on transition-colors hover:bg-signal/90" aria-label="New meeting">
                <Plus className="h-5 w-5" strokeWidth={2.2} />
              </button>
            ) : (
              <button className="group mt-2 flex h-11 shrink-0 items-center justify-center gap-2 rounded-xl bg-signal text-[13.5px] font-bold text-signal-on transition-colors hover:bg-signal/90">
                <Plus className="h-[18px] w-[18px] transition-transform duration-300 ease-enter group-data-[state=open]:rotate-45" strokeWidth={2.2} />
                <span data-label>New meeting</span>
              </button>
            )
          }
        />

        {/* navigation */}
        <div ref={navBox} className="relative">
          <span ref={pill} className="pointer-events-none absolute inset-x-0 top-0 z-0 rounded-xl bg-brand/[0.14] opacity-0 ring-1 ring-inset ring-brand/25" aria-hidden />
          <SectionLabel collapsed={collapsed}>Overview</SectionLabel>
          <nav className="flex flex-col gap-0.5">
            {main.map((item) => (
              <NavRow key={item.href} item={item} active={item.match(pathname)} collapsed={collapsed} />
            ))}
          </nav>

          {workspace && wsNav.length > 0 && (
            <>
              <SectionLabel collapsed={collapsed}>{workspace.name}</SectionLabel>
              <nav className={cn("relative flex flex-col gap-0.5", !collapsed && "ml-[21px] border-l border-hairline-strong pl-2")}>
                {wsNav.map((item) => (
                  <NavRow key={item.href} item={item} active={item.match(pathname)} collapsed={collapsed} />
                ))}
              </nav>
            </>
          )}
        </div>

        {/* workspaces list */}
        {!collapsed && (
          <div data-label className="mt-5 rounded-2xl ring-1 ring-inset ring-hairline">
            <div className="flex items-center justify-between px-3 pb-1 pt-3">
              <span className="text-[11px] font-semibold uppercase tracking-[0.06em] text-content-3">Workspaces</span>
              <Link href="/workspaces" className="text-[11.5px] font-semibold text-content-3 hover:text-content">
                All
              </Link>
            </div>
            <div className="px-1.5 pb-1.5">
              {workspaces.slice(0, 5).map((w, i) => (
                <button
                  key={w.id}
                  onClick={() => switchWorkspace(w.id)}
                  className={cn(
                    "flex h-9 w-full items-center gap-2.5 rounded-xl px-1.5 text-left text-[13px] font-semibold transition-colors hover:bg-content/[0.05]",
                    workspace?.id === w.id ? "bg-brand/[0.10] text-content" : "text-content-2"
                  )}
                >
                  <WorkspaceGlyph name={w.name} size={22} />
                  <span className="min-w-0 flex-1 truncate">{w.name}</span>
                  {i < 9 && <Kbd>⌘{i + 1}</Kbd>}
                </button>
              ))}
              <button onClick={() => router.push("/workspaces?new=1")} className="flex h-9 w-full items-center gap-2.5 rounded-xl px-1.5 text-left text-[13px] font-semibold text-content-3 transition-colors hover:bg-content/[0.05] hover:text-content">
                <span className="grid h-[22px] w-[22px] place-items-center rounded-[7px] ring-1 ring-inset ring-hairline-strong">
                  <Plus className="h-3.5 w-3.5" />
                </span>
                Create a workspace
              </button>
            </div>
          </div>
        )}

        <div className="mt-auto" />

        {/* foot */}
        <div className={cn("mt-4 flex shrink-0 flex-col gap-0.5", collapsed && "items-center")}>
          <NotificationPopover side="right" align="end">
            {(unread) =>
              collapsed ? (
                <button className="relative grid h-11 w-11 place-items-center rounded-full text-content-3 hover:text-content" aria-label="Notifications">
                  <Bell className="h-[18px] w-[18px]" strokeWidth={1.8} />
                  {unread > 0 && <span className="absolute right-2.5 top-2.5 h-2 w-2 rounded-full bg-brand ring-2 ring-sheet" />}
                </button>
              ) : (
                <button className="flex h-10 items-center gap-3 rounded-xl px-3 text-[13.5px] font-semibold text-content-2 transition-colors hover:bg-content/[0.05] hover:text-content data-[state=open]:text-content">
                  <Bell className="h-[18px] w-[18px] text-content-3" strokeWidth={1.8} />
                  <span className="flex-1 text-left">Notifications</span>
                  {unread > 0 && <span className="grid h-5 min-w-5 place-items-center rounded-full px-1.5 text-[10.5px] font-bold bg-brand/20 text-content ring-1 ring-inset ring-brand/30">{unread > 99 ? "99+" : unread}</span>}
                </button>
              )
            }
          </NotificationPopover>
          <AccountMenu
            side="right"
            align="end"
            trigger={
              <button
                className={cn(
                  "mt-1 flex items-center gap-3 rounded-2xl text-left transition-colors hover:bg-content/[0.05] data-[state=open]:bg-content/[0.06]",
                  collapsed ? "h-12 w-12 justify-center" : "p-2"
                )}
                aria-label="Account"
              >
                <Avatar name={name} src={user?.imageUrl} size={34} presence="online" />
                {!collapsed && (
                  <>
                    <span data-label className="min-w-0 flex-1">
                      <span className="block truncate text-[13px] font-bold">{name}</span>
                      <span className="block truncate text-[11.5px] text-content-3">{user?.primaryEmailAddress?.emailAddress}</span>
                    </span>
                    <ChevronsUpDown data-label className="h-4 w-4 text-content-3" />
                  </>
                )}
              </button>
            }
          />
        </div>
      </div>
    </aside>
  );
}

/** Top strip inside the workspace: search, theme and notifications, right-aligned. */
function TopBar() {
  const { openPalette, workspace } = useShell();
  const [theme] = useTheme();
  const { user, name } = useDisplayName();
  const dark = theme !== "light";

  return (
    <div className="sticky top-0 z-30 flex h-16 items-center gap-3 bg-canvas/85 px-4 backdrop-blur-md sm:px-6 lg:h-[68px] lg:px-2">
      {/* phones: brand + workspace */}
      <Link href="/dashboard" className="lg:hidden" aria-label="Syntra">
        <BrandTile size={32} />
      </Link>
      <ContextSwitcher
        trigger={
          <button className="flex min-w-0 items-center gap-2 rounded-full bg-sheet py-1 pl-1 pr-3 ring-1 ring-inset ring-hairline lg:hidden">
            <WorkspaceGlyph name={workspace?.name ?? name} size={26} />
            <span className="truncate text-[13px] font-bold">{workspace?.name ?? "Personal"}</span>
            <ChevronsUpDown className="h-3.5 w-3.5 shrink-0 text-content-3" />
          </button>
        }
      />

      <button
        onClick={openPalette}
        className="ml-auto hidden h-11 w-full max-w-[420px] items-center gap-2.5 rounded-full bg-sheet px-4 text-[13px] text-content-3 ring-1 ring-inset ring-hairline transition-colors hover:ring-hairline-strong md:flex lg:ml-0"
      >
        <Search className="h-4 w-4" strokeWidth={1.8} />
        Search meetings, decisions, people…
        <Kbd className="ml-auto">⌘K</Kbd>
      </button>

      <div className="ml-auto flex items-center gap-2">
        {/* where you are: the workspace new meetings go to, and the way to change it */}
        <ContextSwitcher
          align="end"
          trigger={
            <button
              className="hidden h-10 items-center gap-2 rounded-full bg-sheet py-1 pl-1.5 pr-3 text-[13px] ring-1 ring-inset ring-hairline transition-colors hover:ring-hairline-strong data-[state=open]:ring-hairline-strong lg:flex"
              aria-label={`Working in ${workspace?.name ?? "Personal"}. Switch workspace`}
            >
              <span key={workspace?.id ?? "personal"} className="ws-swap flex items-center gap-2">
                <WorkspaceGlyph name={workspace?.name ?? name} size={26} />
                <span className="text-content-3">Working in</span>
                <span className="max-w-[12rem] truncate font-semibold text-content">{workspace?.name ?? "Personal"}</span>
              </span>
              <ChevronsUpDown className="h-3.5 w-3.5 shrink-0 text-content-3" />
            </button>
          }
        />
        <button onClick={openPalette} className="grid h-10 w-10 place-items-center rounded-full bg-sheet text-content-2 ring-1 ring-inset ring-hairline md:hidden" aria-label="Search">
          <Search className="h-[18px] w-[18px]" strokeWidth={1.8} />
        </button>
        <Hint label={dark ? "Switch to light" : "Switch to dark"} side="bottom">
          <button
            onClick={(e) => sweepTheme(dark ? "light" : "dark", e.currentTarget)}
            className="grid h-10 w-10 place-items-center rounded-full bg-sheet text-content-2 ring-1 ring-inset ring-hairline transition-colors hover:text-content hover:ring-hairline-strong"
            aria-label="Toggle theme"
          >
            {dark ? <Sun className="h-[18px] w-[18px]" strokeWidth={1.8} /> : <Moon className="h-[18px] w-[18px]" strokeWidth={1.8} />}
          </button>
        </Hint>
        <NotificationPopover side="bottom" align="end">
          {(unread) => (
            <button className="relative grid h-10 w-10 place-items-center rounded-full bg-sheet text-content-2 ring-1 ring-inset ring-hairline transition-colors hover:text-content hover:ring-hairline-strong lg:hidden" aria-label="Notifications">
              <Bell className="h-[18px] w-[18px]" strokeWidth={1.8} />
              {unread > 0 && <span className="absolute right-2.5 top-2.5 h-2 w-2 rounded-full bg-brand ring-2 ring-sheet" />}
            </button>
          )}
        </NotificationPopover>
        <AccountMenu
          side="bottom"
          align="end"
          trigger={
            <button className="flex items-center gap-2.5 rounded-full bg-sheet py-1 pl-1 pr-1 ring-1 ring-inset ring-hairline sm:pr-3 lg:hidden" aria-label="Account">
              <Avatar name={name} src={user?.imageUrl} size={32} />
            </button>
          }
        />
      </div>
    </div>
  );
}

function BottomTabs() {
  const pathname = usePathname() ?? "";
  const tab = (href: string, label: string, Icon: typeof LayoutGrid, active: boolean) => (
    <Link
      href={href}
      aria-current={active ? "page" : undefined}
      className={cn("flex h-12 flex-1 flex-col items-center justify-center gap-0.5 rounded-full text-[10.5px] font-semibold transition-colors", active ? "text-content" : "text-content-3")}
    >
      <Icon className="h-5 w-5" strokeWidth={active ? 2 : 1.7} />
      {label}
    </Link>
  );
  return (
    <nav
      className="surface-dark fixed inset-x-3 bottom-[max(12px,env(safe-area-inset-bottom))] z-30 flex h-16 items-center gap-1 rounded-full border border-hairline bg-sheet px-2 text-content lg:hidden"
      aria-label="Primary"
    >
      {tab("/dashboard", "Home", LayoutGrid, pathname === "/dashboard")}
      {tab("/meetings", "Meetings", CalendarDays, pathname.startsWith("/meetings"))}
      <div className="flex flex-1 items-center justify-center">
        <NewMeetingMenu
          align="center"
          side="top"
          trigger={
            <button className="grid h-12 w-12 place-items-center rounded-full bg-signal text-signal-on transition-colors hover:bg-signal/90" aria-label="New meeting">
              <Plus className="h-5 w-5" strokeWidth={2.3} />
            </button>
          }
        />
      </div>
      {tab("/recordings", "Library", Clapperboard, pathname.startsWith("/recordings"))}
      {tab("/settings", "You", SquareUser, pathname.startsWith("/settings"))}
    </nav>
  );
}

/**
 * The frame: a dark floor, the sidebar panel floating on the left, and the
 * page composed of its own panels on the right under a slim top strip.
 */
export default function AppShell({ children }: { children: ReactNode }) {
  const main = useRef<HTMLElement>(null);
  useWorkspaceShift(main);
  useUnreadCount();
  return (
    <div className="flex min-h-dvh gap-3 bg-canvas lg:p-3">
      <a href="#main" className="sr-only z-50 rounded-full bg-content px-4 py-2 text-canvas focus:not-sr-only focus:fixed focus:left-3 focus:top-3">
        Skip to content
      </a>
      <Sidebar />
      <div className="flex min-w-0 flex-1 flex-col">
        <TopBar />
        <AccountNotice />
        <main id="main" ref={main} className="relative flex-1 px-4 pb-28 pt-2 sm:px-6 lg:px-2 lg:pb-4">
          {children}
        </main>
      </div>
      <BottomTabs />
      <MessageAlerts />
    </div>
  );
}
