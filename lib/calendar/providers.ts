import "server-only";

import { siteUrl } from "@/lib/site";

/**
 * Google Calendar and Microsoft Graph (Outlook) adapters. Only HTTP here;
 * token storage and refresh are in connections.ts, meeting sync in sync.ts.
 *
 * Google needs GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET (OAuth client, web
 * type; calendar.events is a sensitive scope, so the consent screen needs
 * Google verification before public launch). Microsoft needs
 * MICROSOFT_CLIENT_ID / MICROSOFT_CLIENT_SECRET (MICROSOFT_TENANT defaults
 * to "common" for work and personal accounts).
 */

export type CalendarProvider = "google" | "microsoft";

export type TokenSet = { accessToken: string; refreshToken?: string; expiresAt: Date; scopes?: string; email?: string };

export type ProviderEvent = {
  title: string;
  description: string;
  url: string;
  start: Date;
  end: Date;
  attendees: { email: string; name?: string | null }[];
  /** Stable per meeting; lets Google dedupe a retried create. */
  meetingId: string;
};

/** A provider response that means the grant is gone: the user must reconnect. */
export class CalendarAuthError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "CalendarAuthError";
  }
}

export class CalendarApiError extends Error {
  constructor(
    message: string,
    public readonly status: number
  ) {
    super(message);
    this.name = "CalendarApiError";
  }
}

export function providerConfigured(p: CalendarProvider): boolean {
  if (!process.env.CALENDAR_TOKEN_KEY) return false;
  return p === "google"
    ? !!(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET)
    : !!(process.env.MICROSOFT_CLIENT_ID && process.env.MICROSOFT_CLIENT_SECRET);
}

export function redirectUri(p: CalendarProvider): string {
  return new URL(`/api/calendar/${p}/callback`, siteUrl()).toString();
}

const GOOGLE_SCOPES = [
  "openid",
  "email",
  "https://www.googleapis.com/auth/calendar.events",
  "https://www.googleapis.com/auth/calendar.freebusy",
].join(" ");
const MS_SCOPES = "offline_access openid email User.Read Calendars.ReadWrite";
const msTenant = () => process.env.MICROSOFT_TENANT || "common";

export function authorizeUrl(p: CalendarProvider, state: string): string {
  if (p === "google") {
    const u = new URL("https://accounts.google.com/o/oauth2/v2/auth");
    u.search = new URLSearchParams({
      client_id: process.env.GOOGLE_CLIENT_ID!,
      redirect_uri: redirectUri(p),
      response_type: "code",
      scope: GOOGLE_SCOPES,
      access_type: "offline",
      prompt: "consent",
      include_granted_scopes: "true",
      state,
    }).toString();
    return u.toString();
  }
  const u = new URL(`https://login.microsoftonline.com/${msTenant()}/oauth2/v2.0/authorize`);
  u.search = new URLSearchParams({
    client_id: process.env.MICROSOFT_CLIENT_ID!,
    redirect_uri: redirectUri(p),
    response_type: "code",
    response_mode: "query",
    scope: MS_SCOPES,
    prompt: "select_account",
    state,
  }).toString();
  return u.toString();
}

function tokenEndpoint(p: CalendarProvider) {
  return p === "google" ? "https://oauth2.googleapis.com/token" : `https://login.microsoftonline.com/${msTenant()}/oauth2/v2.0/token`;
}

function clientCreds(p: CalendarProvider) {
  return p === "google"
    ? { client_id: process.env.GOOGLE_CLIENT_ID!, client_secret: process.env.GOOGLE_CLIENT_SECRET! }
    : { client_id: process.env.MICROSOFT_CLIENT_ID!, client_secret: process.env.MICROSOFT_CLIENT_SECRET! };
}

function emailFromIdToken(idToken: unknown): string | undefined {
  if (typeof idToken !== "string") return undefined;
  try {
    const claims = JSON.parse(Buffer.from(idToken.split(".")[1], "base64url").toString("utf8")) as Record<string, unknown>;
    const e = claims.email ?? claims.preferred_username;
    return typeof e === "string" ? e : undefined;
  } catch {
    return undefined;
  }
}

async function tokenRequest(p: CalendarProvider, params: Record<string, string>): Promise<TokenSet> {
  const res = await fetch(tokenEndpoint(p), {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ ...clientCreds(p), ...params }),
    signal: AbortSignal.timeout(15_000),
    cache: "no-store",
  });
  const json = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) {
    // invalid_grant: refresh token revoked/expired, or the user removed access.
    if (json.error === "invalid_grant" || res.status === 401) throw new CalendarAuthError(String(json.error_description ?? json.error ?? "Access revoked"));
    throw new CalendarApiError(String(json.error_description ?? json.error ?? `Token request failed (${res.status})`), res.status);
  }
  return {
    accessToken: String(json.access_token),
    refreshToken: typeof json.refresh_token === "string" ? json.refresh_token : undefined,
    expiresAt: new Date(Date.now() + (Number(json.expires_in) || 3600) * 1000 - 60_000),
    scopes: typeof json.scope === "string" ? json.scope : undefined,
    email: emailFromIdToken(json.id_token),
  };
}

export function exchangeCode(p: CalendarProvider, code: string) {
  return tokenRequest(p, {
    grant_type: "authorization_code",
    code,
    redirect_uri: redirectUri(p),
    ...(p === "microsoft" ? { scope: MS_SCOPES } : {}),
  });
}

export function refreshAccess(p: CalendarProvider, refreshToken: string) {
  return tokenRequest(p, { grant_type: "refresh_token", refresh_token: refreshToken, ...(p === "microsoft" ? { scope: MS_SCOPES } : {}) });
}

/** Google lets an app revoke its own grant; Microsoft has no per-app revoke endpoint (users remove it in their account). */
export async function revokeGrant(p: CalendarProvider, token: string): Promise<void> {
  if (p !== "google") return;
  await fetch(`https://oauth2.googleapis.com/revoke?token=${encodeURIComponent(token)}`, { method: "POST", signal: AbortSignal.timeout(10_000) }).catch(() => {});
}

async function api<T>(accessToken: string, method: string, url: string, body?: unknown): Promise<T | null> {
  const res = await fetch(url, {
    method,
    headers: { Authorization: `Bearer ${accessToken}`, "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(15_000),
    cache: "no-store",
  });
  if (res.status === 401) throw new CalendarAuthError("Calendar access was revoked");
  if (res.status === 204) return null;
  const json = (await res.json().catch(() => ({}))) as { error?: { message?: string } };
  if (!res.ok) throw new CalendarApiError(json.error?.message ?? `Calendar request failed (${res.status})`, res.status);
  return json as T;
}

const G = "https://www.googleapis.com/calendar/v3";
const MS = "https://graph.microsoft.com/v1.0";

function googleBody(e: ProviderEvent) {
  return {
    summary: e.title,
    description: `${e.description ? `${e.description}\n\n` : ""}Join on Syntra: ${e.url}`,
    location: e.url,
    start: { dateTime: e.start.toISOString(), timeZone: "UTC" },
    end: { dateTime: e.end.toISOString(), timeZone: "UTC" },
    attendees: e.attendees.map((a) => ({ email: a.email, displayName: a.name ?? undefined })),
    source: { title: "Syntra", url: e.url },
    reminders: { useDefault: true },
  };
}

function msBody(e: ProviderEvent) {
  const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  return {
    subject: e.title,
    body: { contentType: "HTML", content: `${e.description ? `<p>${esc(e.description)}</p>` : ""}<p>Join on Syntra: <a href="${esc(e.url)}">${esc(e.url)}</a></p>` },
    start: { dateTime: e.start.toISOString().replace("Z", ""), timeZone: "UTC" },
    end: { dateTime: e.end.toISOString().replace("Z", ""), timeZone: "UTC" },
    location: { displayName: e.url },
    attendees: e.attendees.map((a) => ({ emailAddress: { address: a.email, name: a.name ?? a.email }, type: "required" })),
    isOnlineMeeting: false,
    // Idempotency: Graph returns the existing event for the same transactionId.
    transactionId: `syntra-${e.meetingId}`,
  };
}

/** Google event ids must be base32hex (a-v, 0-9), 5-1024 chars: derived from the meeting id so a retried insert conflicts (409) instead of duplicating. */
export function googleEventId(meetingId: string): string {
  return ("syntra" + meetingId.toLowerCase().replace(/[^a-v0-9]/g, "")).slice(0, 1024);
}

export async function createEvent(p: CalendarProvider, token: string, e: ProviderEvent): Promise<string> {
  if (p === "google") {
    const id = googleEventId(e.meetingId);
    try {
      const r = await api<{ id: string }>(token, "POST", `${G}/calendars/primary/events?sendUpdates=all`, { id, ...googleBody(e) });
      return r!.id;
    } catch (err) {
      if (err instanceof CalendarApiError && err.status === 409) {
        await updateEvent(p, token, id, e);
        return id;
      }
      throw err;
    }
  }
  const r = await api<{ id: string }>(token, "POST", `${MS}/me/events`, msBody(e));
  return r!.id;
}

export async function updateEvent(p: CalendarProvider, token: string, eventId: string, e: ProviderEvent): Promise<void> {
  if (p === "google") {
    await api(token, "PATCH", `${G}/calendars/primary/events/${encodeURIComponent(eventId)}?sendUpdates=all`, { ...googleBody(e), status: "confirmed" });
    return;
  }
  const { transactionId: _t, ...body } = msBody(e);
  void _t;
  await api(token, "PATCH", `${MS}/me/events/${encodeURIComponent(eventId)}`, body);
}

/** Cancels for everyone (attendees receive the provider's cancellation). A missing event counts as done. */
export async function cancelEvent(p: CalendarProvider, token: string, eventId: string): Promise<void> {
  try {
    if (p === "google") {
      await api(token, "DELETE", `${G}/calendars/primary/events/${encodeURIComponent(eventId)}?sendUpdates=all`);
    } else {
      await api(token, "POST", `${MS}/me/events/${encodeURIComponent(eventId)}/cancel`, { comment: "This meeting was cancelled in Syntra." });
    }
  } catch (err) {
    if (err instanceof CalendarApiError && (err.status === 404 || err.status === 410)) return;
    throw err;
  }
}

export type BusyRange = { start: string; end: string };

export async function busyRanges(p: CalendarProvider, token: string, from: Date, to: Date): Promise<BusyRange[]> {
  if (p === "google") {
    const r = await api<{ calendars?: { primary?: { busy?: BusyRange[] } } }>(token, "POST", `${G}/freeBusy`, {
      timeMin: from.toISOString(),
      timeMax: to.toISOString(),
      items: [{ id: "primary" }],
    });
    return r?.calendars?.primary?.busy ?? [];
  }
  const u = new URL(`${MS}/me/calendarView`);
  u.search = new URLSearchParams({
    startDateTime: from.toISOString(),
    endDateTime: to.toISOString(),
    $select: "start,end,showAs,isCancelled",
    $top: "200",
  }).toString();
  const r = await api<{ value?: { start: { dateTime: string }; end: { dateTime: string }; showAs: string; isCancelled: boolean }[] }>(token, "GET", u.toString());
  return (r?.value ?? [])
    .filter((v) => !v.isCancelled && v.showAs !== "free")
    .map((v) => ({ start: new Date(v.start.dateTime + "Z").toISOString(), end: new Date(v.end.dateTime + "Z").toISOString() }));
}
