/**
 * Error reporting with no SDK and no new dependency, usable from the Node and
 * Edge runtimes (instrumentation.ts runs in both).
 *
 * Every report is written as one structured JSON line to the function log
 * (Vercel keeps these and can forward them with a log drain). If SENTRY_DSN
 * is set, the same report is also sent to Sentry's envelope endpoint, which
 * gives grouping, alerts and the error digest to match against.
 *
 * Deliberately sends no request headers, cookies or bodies: only the path,
 * method, route and the error itself, so tokens and personal data stay out
 * of the error tracker.
 */

export type ErrorContext = {
  source: "server" | "client";
  path?: string;
  method?: string;
  routePath?: string;
  routeType?: string;
  digest?: string;
  extra?: Record<string, string | number | boolean | null | undefined>;
};

function describe(error: unknown): { type: string; message: string; stack?: string } {
  if (error instanceof Error) return { type: error.name || "Error", message: error.message, stack: error.stack };
  if (typeof error === "object" && error && "message" in error) return { type: "Error", message: String((error as { message: unknown }).message) };
  return { type: "Error", message: String(error) };
}

function parseDsn(dsn: string): { endpoint: string; key: string } | null {
  try {
    const u = new URL(dsn);
    const projectId = u.pathname.replace(/^\/+|\/+$/g, "");
    if (!u.username || !projectId) return null;
    return { endpoint: `${u.protocol}//${u.host}/api/${projectId}/envelope/`, key: u.username };
  } catch {
    return null;
  }
}

async function sendToSentry(dsn: string, err: ReturnType<typeof describe>, ctx: ErrorContext) {
  const target = parseDsn(dsn);
  if (!target) return;
  const eventId = crypto.randomUUID().replace(/-/g, "");
  const event = {
    event_id: eventId,
    timestamp: Date.now() / 1000,
    platform: "javascript",
    level: "error",
    environment: process.env.VERCEL_ENV ?? process.env.NODE_ENV ?? "development",
    release: process.env.VERCEL_GIT_COMMIT_SHA,
    exception: { values: [{ type: err.type, value: err.message.slice(0, 2000) }] },
    tags: { source: ctx.source, route: ctx.routePath, routeType: ctx.routeType, digest: ctx.digest },
    request: ctx.path ? { url: ctx.path, method: ctx.method } : undefined,
    extra: { ...ctx.extra, stack: err.stack?.slice(0, 8000) },
  };
  const envelope = `${JSON.stringify({ event_id: eventId, sent_at: new Date().toISOString() })}\n${JSON.stringify({ type: "event" })}\n${JSON.stringify(event)}`;
  await fetch(target.endpoint, {
    method: "POST",
    headers: {
      "Content-Type": "application/x-sentry-envelope",
      "X-Sentry-Auth": `Sentry sentry_version=7, sentry_key=${target.key}, sentry_client=syntra-monitoring/1.0`,
    },
    body: envelope,
    signal: AbortSignal.timeout(2500),
  });
}

/** Never throws: monitoring must not turn one error into two. */
export async function reportError(error: unknown, ctx: ErrorContext): Promise<void> {
  const err = describe(error);
  try {
    console.error(
      JSON.stringify({ level: "error", at: new Date().toISOString(), ...ctx, error: { type: err.type, message: err.message, stack: err.stack?.slice(0, 4000) } })
    );
  } catch {
    // ignore
  }
  const dsn = process.env.SENTRY_DSN;
  if (!dsn) return;
  try {
    await sendToSentry(dsn, err, ctx);
  } catch (e) {
    console.error("error report could not be delivered", e);
  }
}
