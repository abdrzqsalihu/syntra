"use client";

import { Menu, X } from "lucide-react";
import Link from "next/link";
import { AnimatePresence, LayoutGroup, motion, useMotionTemplate, useReducedMotion, useScroll, useSpring, useTransform } from "motion/react";
import { useEffect, useRef, useState } from "react";

import { Wordmark } from "@/components/brand/DotMark";
import { cn } from "@/lib/utils";

import { EASE, NAV_OFFSET, SPRING_NAV, scrollToId } from "./motion";
import ThemeToggle from "./ThemeToggle";

const LINKS: { id: string; href: string; label: string; also?: string[] }[] = [
  { id: "lifecycle", href: "#lifecycle", label: "How it works", also: ["step-schedule", "step-meet", "step-keep"] },
  { id: "room", href: "#room", label: "Video calls" },
  { id: "after", href: "#after", label: "Follow-up" },
  { id: "workspaces", href: "#workspaces", label: "Workspaces" },
];

const ease = EASE.out;

/**
 * One header that becomes a floating island as you scroll. Width, offset,
 * radius, height, background and edge are all driven by the same spring off
 * the scroll position, so it narrows into the island continuously instead
 * of swapping between two bars. The current section is marked with a pill
 * that slides between links; small screens get a menu that drops out of the
 * island itself. Whether the visitor is signed in is decided on the server.
 */
export default function SiteHeaderBar({ signedIn }: { signedIn: boolean }) {
  const reduce = useReducedMotion();
  const [vw, setVw] = useState(1440);
  const [active, setActive] = useState<string | null>(null);
  const [hover, setHover] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const menuBtn = useRef<HTMLButtonElement>(null);

  // Section jumps land below the floating bar (the lifecycle lands exactly at its start, where the stage pins).
  const jump = (e: React.MouseEvent, id: string) => {
    e.preventDefault();
    setOpen(false);
    scrollToId(id, id === "lifecycle" ? NAV_OFFSET : 0);
    history.replaceState(null, "", `#${id}`);
  };

  useEffect(() => {
    const on = () => setVw(window.innerWidth);
    on();
    window.addEventListener("resize", on);
    return () => window.removeEventListener("resize", on);
  }, []);

  // Which section is under the middle of the screen.
  useEffect(() => {
    const ids = LINKS.flatMap((l) => [l.id, ...(l.also ?? [])]);
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          if (!e.isIntersecting) continue;
          const link = LINKS.find((l) => l.id === e.target.id || l.also?.includes(e.target.id));
          if (link) setActive(link.id);
        }
      },
      { rootMargin: "-48% 0px -48% 0px" }
    );
    ids.forEach((id) => {
      const el = document.getElementById(id);
      if (el) io.observe(el);
    });
    const top = () => window.scrollY < 200 && setActive(null);
    window.addEventListener("scroll", top, { passive: true });
    return () => (io.disconnect(), window.removeEventListener("scroll", top));
  }, []);

  // Close the menu on Escape and when the screen grows past it.
  useEffect(() => {
    if (!open) return;
    const key = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      setOpen(false);
      menuBtn.current?.focus();
    };
    window.addEventListener("keydown", key);
    if (vw >= 1024) setOpen(false);
    return () => window.removeEventListener("keydown", key);
  }, [open, vw]);

  const desktop = vw >= 1024;
  const target = Math.min(1120, vw - 24);
  const { scrollY } = useScroll();
  const raw = useTransform(scrollY, [0, 140], [0, 1], { clamp: true });
  const spring = useSpring(raw, SPRING_NAV);
  const p = reduce ? raw : spring;

  // Full width at rest (no guessed pixel width before the viewport is measured), then narrowing to the island.
  const width = useTransform(p, (v) => (v <= 0.001 ? "100%" : `${vw - (vw - target) * v}px`));
  const top = useTransform(p, [0, 1], [0, 12]);
  const radius = useTransform(p, [0, 1], [0, 16]);
  const height = useTransform(p, [0, 1], desktop ? [76, 62] : [64, 58]);
  const padX = useTransform(p, [0, 1], desktop ? [32, 18] : [20, 14]);
  const bgA = useTransform(p, [0, 1], [1, 0.86]);
  const lineA = useTransform(p, [0, 1], [0.07, 0]);
  const ringA = useTransform(p, [0, 1], [0, 0.09]);
  const mark = useTransform(p, [0, 1], [1, 0.92]);
  const background = useMotionTemplate`rgb(var(--mk-page) / ${bgA})`;
  // Flat: the bar's bottom rule hands over to a hairline drawn inside the island's edge. No drop shadow.
  const boxShadow = useMotionTemplate`0 1px 0 rgb(var(--mk-line) / ${lineA}), inset 0 0 0 1px rgb(var(--mk-line) / ${ringA})`;

  const linkCls = "relative z-10 inline-flex h-9 items-center rounded-lg px-3.5 text-[14.5px] font-medium transition-colors duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/60";
  const quiet =
    "inline-flex h-10 items-center rounded-[9px] px-4 text-[14.5px] font-medium transition-[background-color,color,transform] duration-200 active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/60";

  return (
    <header className="pointer-events-none fixed inset-x-0 top-0 z-50 flex justify-center">
      <motion.div
        style={{ width, marginTop: top, borderRadius: radius, background, boxShadow }}
        className="pointer-events-auto overflow-hidden backdrop-blur-md backdrop-saturate-150"
      >
        <motion.div style={{ height, paddingLeft: padX, paddingRight: padX }} className="flex items-center gap-3 xl:gap-5">
          <Link href="/" aria-label="Syntra home" className="shrink-0 rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/60" onClick={() => setOpen(false)}>
            <motion.span style={{ scale: mark, transformOrigin: "0% 50%" }} className="block">
              <Wordmark size={30} />
            </motion.span>
          </Link>

          <LayoutGroup id="site-nav">
            <nav aria-label="Sections" className="ml-3 hidden items-center lg:flex" onMouseLeave={() => setHover(null)}>
              {LINKS.map((l) => {
                const on = active === l.id;
                return (
                  <a
                    key={l.id}
                    href={l.href}
                    onClick={(e) => jump(e, l.id)}
                    aria-current={on ? "true" : undefined}
                    onMouseEnter={() => setHover(l.id)}
                    onFocus={() => setHover(l.id)}
                    onBlur={() => setHover(null)}
                    className={cn(linkCls, on ? "text-content" : "text-content/70 hover:text-content")}
                  >
                    {on && (
                      <motion.span
                        layoutId="nav-active"
                        className="absolute inset-0 -z-10 rounded-lg bg-[rgb(var(--mk-line)/0.07)]"
                        transition={{ duration: reduce ? 0 : 0.45, ease }}
                      />
                    )}
                    {hover === l.id && !on && (
                      <motion.span
                        layoutId="nav-hover"
                        className="absolute inset-0 -z-10 rounded-lg bg-[rgb(var(--mk-line)/0.035)]"
                        transition={{ duration: reduce ? 0 : 0.3, ease }}
                      />
                    )}
                    {l.label}
                  </a>
                );
              })}
            </nav>
          </LayoutGroup>

          <div className="ml-auto flex items-center gap-1.5 sm:gap-2">
            <ThemeToggle className="h-10 w-10 rounded-[9px] ring-0 hover:bg-[rgb(var(--mk-line)/0.06)]" />
            <span aria-hidden className="mx-1 hidden h-5 w-px bg-[rgb(var(--mk-line)/0.12)] md:block" />
            {signedIn ? (
              <Link href="/dashboard" className={cn(quiet, "hidden bg-content text-canvas hover:bg-content/90 sm:inline-flex")}>
                Open dashboard
              </Link>
            ) : (
              <>
                <Link href="/sign-in" className={cn(quiet, "hidden text-content/80 hover:bg-[rgb(var(--mk-line)/0.05)] hover:text-content md:inline-flex")}>
                  Log in
                </Link>
                <Link href="/sign-up" className={cn(quiet, "hidden bg-content text-canvas hover:bg-content/90 sm:inline-flex")}>
                  Start a meeting
                </Link>
              </>
            )}
            <button
              ref={menuBtn}
              type="button"
              onClick={() => setOpen((o) => !o)}
              aria-expanded={open}
              aria-controls="site-menu"
              aria-label={open ? "Close menu" : "Open menu"}
              className="relative grid h-10 w-10 place-items-center rounded-[9px] text-content transition-[background-color,transform] hover:bg-[rgb(var(--mk-line)/0.06)] active:scale-[0.95] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/60 lg:hidden"
            >
              <Menu className={cn("absolute h-5 w-5 transition-[opacity,transform] duration-300 ease-enter", open ? "rotate-90 scale-50 opacity-0" : "opacity-100")} />
              <X className={cn("absolute h-5 w-5 transition-[opacity,transform] duration-300 ease-enter", open ? "opacity-100" : "-rotate-90 scale-50 opacity-0")} />
            </button>
          </div>
        </motion.div>

        {/* the menu drops out of the island on small screens */}
        <AnimatePresence initial={false}>
          {open && (
            <motion.div
              id="site-menu"
              key="menu"
              initial={reduce ? { opacity: 0 } : { height: 0, opacity: 0 }}
              animate={reduce ? { opacity: 1 } : { height: "auto", opacity: 1 }}
              exit={reduce ? { opacity: 0 } : { height: 0, opacity: 0 }}
              transition={{ duration: 0.45, ease }}
              className="lg:hidden"
            >
              <nav aria-label="Sections" className="flex flex-col border-t border-[rgb(var(--mk-line)/0.08)] px-3 pb-3 pt-2">
                {LINKS.map((l, i) => (
                  <motion.a
                    key={l.id}
                    href={l.href}
                    onClick={(e) => jump(e, l.id)}
                    initial={reduce ? false : { opacity: 0, y: -6 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ duration: 0.35, delay: 0.05 + i * 0.04, ease }}
                    aria-current={active === l.id ? "true" : undefined}
                    className={cn(
                      "flex h-12 items-center justify-between rounded-xl px-3 text-[16px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/60",
                      active === l.id ? "bg-[rgb(var(--mk-line)/0.06)] text-content" : "text-content/80 hover:bg-[rgb(var(--mk-line)/0.04)]"
                    )}
                  >
                    {l.label}
                    {active === l.id && <span className="h-1.5 w-1.5 rounded-full bg-brand" aria-hidden />}
                  </motion.a>
                ))}
                <div className="mt-2 grid grid-cols-2 gap-2 border-t border-[rgb(var(--mk-line)/0.08)] pt-3">
                  {signedIn ? (
                    <Link href="/dashboard" onClick={() => setOpen(false)} className={cn(quiet, "col-span-2 justify-center bg-content text-canvas")}>
                      Open dashboard
                    </Link>
                  ) : (
                    <>
                      <Link href="/sign-in" onClick={() => setOpen(false)} className={cn(quiet, "justify-center border border-[rgb(var(--mk-line)/0.2)] text-content")}>
                        Log in
                      </Link>
                      <Link href="/sign-up" onClick={() => setOpen(false)} className={cn(quiet, "justify-center bg-content text-canvas")}>
                        Start a meeting
                      </Link>
                    </>
                  )}
                </div>
              </nav>
            </motion.div>
          )}
        </AnimatePresence>
      </motion.div>
    </header>
  );
}
