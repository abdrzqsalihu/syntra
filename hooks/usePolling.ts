import { useCallback, useEffect, useRef } from "react";

type Options = {
  enabled?: boolean;
  /** Run once at the start, not only after the first interval. */
  immediate?: boolean;
  /** Also run when the window gets focus. */
  onFocus?: boolean;
  /** Return true to carry on while the tab is hidden, for what has to work in the background. */
  whileHidden?: () => boolean;
};

/**
 * Calls `run` every `ms` while the tab is visible. Hidden, it stops; visible
 * again, it runs at once and carries on. There is one timer and never two
 * calls at a time: a tick that finds the last one unfinished is skipped.
 *
 * Returns a function that runs it now. Asked during a call, it runs once more
 * after it, since that call may have started too early to see what changed.
 *
 * `run` must be memoised: a new one restarts the polling.
 */
export function usePolling(run: () => Promise<unknown>, ms: number, { enabled = true, immediate = true, onFocus = false, whileHidden }: Options = {}): () => Promise<void> {
  const now = useRef<(() => Promise<void>) | null>(null);
  const background = useRef(whileHidden);
  background.current = whileHidden;

  useEffect(() => {
    if (!enabled) return;
    let timer: ReturnType<typeof setInterval> | undefined;
    let running: Promise<void> | null = null;
    let again = false;
    let stopped = false;

    const start = () =>
      (running = (async () => {
        do {
          again = false;
          try {
            await run();
          } catch {
            /* the next tick tries again */
          }
        } while (again && !stopped);
        running = null;
      })());
    const tick = () => {
      if (!running) start();
    };
    now.current = () => {
      if (!running) return start();
      again = true;
      return running;
    };

    const schedule = (runFirst: boolean) => {
      clearInterval(timer);
      if (document.hidden && !background.current?.()) return;
      if (runFirst) tick();
      timer = setInterval(tick, ms);
    };
    const onVisibility = () => schedule(!document.hidden);

    schedule(immediate);
    document.addEventListener("visibilitychange", onVisibility);
    if (onFocus) window.addEventListener("focus", tick);
    return () => {
      stopped = true;
      now.current = null;
      clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("focus", tick);
    };
  }, [run, ms, enabled, immediate, onFocus]);

  return useCallback(() => now.current?.() ?? Promise.resolve(), []);
}

/**
 * For new-message checks: the page itself raises the desktop alert, so with
 * those allowed it has to keep checking in the background. (Web push only
 * covers the first message of an unread group.)
 */
export const desktopAlertsAllowed = () => typeof Notification !== "undefined" && Notification.permission === "granted";
