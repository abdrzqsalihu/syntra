"use client";

import { useEffect } from "react";

/**
 * Last-resort boundary for an error in the root layout itself. It replaces
 * the whole document, so the app's stylesheet, fonts and theme don't apply:
 * styled inline, following the device's light or dark setting, in the
 * product's own neutrals and action violet.
 */
export default function GlobalError({ error, retry }: { error: unknown; retry: () => void }) {
  const digest = error instanceof Error ? (error as Error & { digest?: string }).digest : undefined;

  useEffect(() => {
    const e: Error & { digest?: string } = error instanceof Error ? error : new Error(String(error));
    fetch("/api/monitoring/client-error", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ message: e.message.slice(0, 2000), digest: e.digest, path: window.location.pathname, stack: e.stack?.slice(0, 8000) }),
      keepalive: true,
    }).catch(() => {});
  }, [error]);

  return (
    <html lang="en">
      <head>
        <title>Something went wrong · Syntra</title>
        <style>{`
          :root { color-scheme: light dark; --bg:#f7f7fa; --ink:#16161d; --muted:#5b5b69; --line:#e4e4ec; }
          @media (prefers-color-scheme: dark) { :root { --bg:#111116; --ink:#f1f1f5; --muted:#a3a3b2; --line:#2a2a34; } }
          body { margin:0; min-height:100dvh; display:flex; align-items:center; background:var(--bg); color:var(--ink);
                 font-family: ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif; }
          main { width:100%; max-width:540px; margin:0 auto; padding:64px 20px; }
          h1 { margin:0; font-size:clamp(2rem,6vw,2.75rem); line-height:1.05; letter-spacing:-0.035em; font-weight:600; }
          p { margin:16px 0 0; max-width:44ch; font-size:15px; line-height:1.6; color:var(--muted); }
          .row { margin-top:36px; padding-top:28px; border-top:1px solid var(--line); display:flex; gap:8px; flex-wrap:wrap; }
          button, a { height:40px; padding:0 16px; border-radius:10px; font:inherit; font-size:14px; font-weight:600; cursor:pointer;
                      display:inline-flex; align-items:center; text-decoration:none; }
          button { border:0; background:#7658D6; color:#fff; }
          a { border:1px solid var(--line); color:var(--ink); background:transparent; }
          code { display:block; margin-top:24px; font-size:12px; color:var(--muted); }
        `}</style>
      </head>
      <body>
        <main>
          <h1>Syntra didn&apos;t load</h1>
          <p>Something went wrong on our side. Your meetings, notes and tasks are safe. Try again in a moment.</p>
          <div className="row">
            <button onClick={() => retry()}>Try again</button>
            {/* A full page load on purpose: the app's own tree just failed. */}
            {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
            <a href="/">Go to Syntra</a>
          </div>
          {digest && <code>Reference: {digest}</code>}
        </main>
      </body>
    </html>
  );
}
