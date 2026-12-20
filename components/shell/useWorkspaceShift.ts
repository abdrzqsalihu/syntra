"use client";

import { usePathname } from "next/navigation";
import { useCallback, useEffect, useRef, type RefObject } from "react";

import { gsap, prefersReducedMotion } from "@/lib/motion";

import { useShell } from "./ShellProvider";

/**
 * Changing workspace carries across the page instead of swapping it. The
 * page's content is revealed from the left -- the sidebar, where you picked
 * the workspace -- behind a soft edge, with a faint violet band riding the
 * edge across, so it reads as entering somewhere else rather than a refresh.
 *
 * It waits for the right content: when the switch navigates (a team's
 * workspace page), it plays once the new page has arrived; when it doesn't
 * (Personal, or you're already there), it plays at once. Restoring the saved
 * context on load doesn't count as a switch. Never blocks clicks; reduced
 * motion gets a short fade.
 */
export function useWorkspaceShift(main: RefObject<HTMLElement | null>) {
  const { workspaceId } = useShell();
  const pathname = usePathname() ?? "";
  const born = useRef(0);
  const prev = useRef(workspaceId);
  const waiting = useRef<number | null>(null);

  useEffect(() => {
    born.current = performance.now();
  }, []);

  const run = useCallback(() => {
    if (waiting.current) window.clearTimeout(waiting.current);
    waiting.current = null;
    const el = main.current;
    if (!el) return;
    if (prefersReducedMotion()) {
      gsap.fromTo(el, { opacity: 0.4 }, { opacity: 1, duration: 0.2, clearProps: "opacity" });
      return;
    }
    gsap.killTweensOf(el);
    el.querySelectorAll(":scope > .ws-band").forEach((b) => b.remove());
    const band = document.createElement("span");
    band.className = "ws-band";
    band.setAttribute("aria-hidden", "true");
    el.appendChild(band);
    el.classList.add("ws-shifting");
    gsap.fromTo(
      el,
      { "--ws": "-20%" },
      {
        "--ws": "105%",
        duration: 0.75,
        ease: "power2.inOut",
        onComplete: () => {
          el.classList.remove("ws-shifting");
          el.style.removeProperty("--ws");
          band.remove();
        },
      }
    );
  }, [main]);

  // A switch: play now if the page won't change, otherwise wait for it to.
  useEffect(() => {
    if (prev.current === workspaceId) return;
    prev.current = workspaceId;
    if (performance.now() - born.current < 1200) return; // the saved context being restored on load
    // Mirrors switchWorkspace: a team opens its page; Personal leaves a team's pages for the dashboard.
    const staying = workspaceId ? pathname.startsWith(`/workspaces/${workspaceId}`) : !pathname.startsWith("/workspaces/");
    if (staying) return void requestAnimationFrame(run);
    waiting.current = window.setTimeout(run, 1500); // fallback if the navigation never lands
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [workspaceId]);

  // The new workspace's page has arrived.
  useEffect(() => {
    if (waiting.current) requestAnimationFrame(run);
  }, [pathname, run]);
}
