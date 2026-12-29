import "server-only";
import { and, eq } from "drizzle-orm";

import { open, seal } from "@/lib/crypto-box";
import { db } from "@/lib/db";
import { calendarConnections, type CalendarConnection } from "@/lib/db/schema";
import { createNotificationOnce } from "@/lib/notify";

import { CalendarAuthError, refreshAccess, revokeGrant, type CalendarProvider, type TokenSet } from "./providers";

/** Stores (or replaces) a user's connection for one provider. Tokens are encrypted at rest. */
export async function saveConnection(userId: string, provider: CalendarProvider, t: TokenSet): Promise<void> {
  const values = {
    userId,
    provider,
    accountEmail: t.email ?? null,
    accessTokenEnc: seal(t.accessToken),
    refreshTokenEnc: t.refreshToken ? seal(t.refreshToken) : null,
    expiresAt: t.expiresAt,
    scopes: t.scopes ?? null,
    status: "active" as const,
    lastError: null,
    updatedAt: new Date(),
  };
  await db
    .insert(calendarConnections)
    .values(values)
    .onConflictDoUpdate({
      target: [calendarConnections.userId, calendarConnections.provider],
      // A re-consent without a new refresh token keeps the old one.
      set: { ...values, refreshTokenEnc: t.refreshToken ? values.refreshTokenEnc : undefined },
    });
}

export async function activeConnection(userId: string): Promise<CalendarConnection | null> {
  const rows = await db
    .select()
    .from(calendarConnections)
    .where(and(eq(calendarConnections.userId, userId), eq(calendarConnections.status, "active")));
  // One calendar drives sync; Google first if somehow both are connected.
  return rows.find((r) => r.provider === "google") ?? rows[0] ?? null;
}

/** Marks the grant as gone and tells the user once (graceful revoked-OAuth handling). */
export async function markRevoked(c: CalendarConnection, reason: string): Promise<void> {
  await db.update(calendarConnections).set({ status: "revoked", lastError: reason.slice(0, 500), updatedAt: new Date() }).where(eq(calendarConnections.id, c.id));
  await createNotificationOnce(c.userId, "calendar_disconnected", { provider: c.provider }, `calendar-revoked:${c.id}:${c.updatedAt.getTime()}`);
}

/** A valid access token, refreshed when near expiry. Throws CalendarAuthError (after marking revoked) if access is gone. */
export async function accessTokenFor(c: CalendarConnection): Promise<string> {
  if (c.expiresAt && c.expiresAt.getTime() > Date.now()) return open(c.accessTokenEnc);
  if (!c.refreshTokenEnc) {
    await markRevoked(c, "No refresh token");
    throw new CalendarAuthError("No refresh token");
  }
  try {
    const t = await refreshAccess(c.provider, open(c.refreshTokenEnc));
    await db
      .update(calendarConnections)
      .set({
        accessTokenEnc: seal(t.accessToken),
        ...(t.refreshToken ? { refreshTokenEnc: seal(t.refreshToken) } : {}),
        expiresAt: t.expiresAt,
        updatedAt: new Date(),
      })
      .where(eq(calendarConnections.id, c.id));
    return t.accessToken;
  } catch (e) {
    if (e instanceof CalendarAuthError) await markRevoked(c, e.message);
    throw e;
  }
}

/** Run a provider call; on revoked access, mark and rethrow. */
export async function withToken<T>(c: CalendarConnection, fn: (token: string) => Promise<T>): Promise<T> {
  const token = await accessTokenFor(c);
  try {
    return await fn(token);
  } catch (e) {
    if (e instanceof CalendarAuthError) await markRevoked(c, e.message);
    throw e;
  }
}

/** User-initiated disconnect (and account deletion): revoke at the provider, then delete. */
export async function revokeCalendarConnection(c: CalendarConnection): Promise<void> {
  try {
    const token = c.refreshTokenEnc ? open(c.refreshTokenEnc) : open(c.accessTokenEnc);
    await revokeGrant(c.provider, token);
  } catch {
    // Undecryptable or already revoked: deleting the row is what matters.
  }
  await db.delete(calendarConnections).where(eq(calendarConnections.id, c.id));
}
