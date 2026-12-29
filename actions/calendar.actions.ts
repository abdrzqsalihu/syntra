"use server";

import { auth } from "@clerk/nextjs/server";
import { and, eq } from "drizzle-orm";

import { limitsForUser } from "@/lib/billing/entitlements";
import { revokeCalendarConnection, withToken } from "@/lib/calendar/connections";
import { busyRanges, CalendarAuthError, providerConfigured, type BusyRange, type CalendarProvider } from "@/lib/calendar/providers";
import { db } from "@/lib/db";
import { calendarConnections } from "@/lib/db/schema";

async function requireUserId() {
  const { userId } = await auth();
  if (!userId) throw new Error("You need to be signed in");
  return userId;
}

export type CalendarStatus = {
  allowed: boolean;
  providers: { provider: CalendarProvider; available: boolean; status: "connected" | "revoked" | "none"; accountEmail: string | null }[];
};

export async function getCalendarStatus(): Promise<CalendarStatus> {
  const userId = await requireUserId();
  const { limits } = await limitsForUser(userId);
  const rows = await db.select().from(calendarConnections).where(eq(calendarConnections.userId, userId));
  return {
    allowed: limits.calendarIntegration,
    providers: (["google", "microsoft"] as const).map((p) => {
      const row = rows.find((r) => r.provider === p);
      return {
        provider: p,
        available: providerConfigured(p),
        status: !row ? "none" : row.status === "active" ? "connected" : "revoked",
        accountEmail: row?.accountEmail ?? null,
      };
    }),
  };
}

export async function disconnectCalendar(provider: CalendarProvider): Promise<void> {
  const userId = await requireUserId();
  const [row] = await db
    .select()
    .from(calendarConnections)
    .where(and(eq(calendarConnections.userId, userId), eq(calendarConnections.provider, provider)));
  if (row) await revokeCalendarConnection(row);
}

/** The signed-in user's busy times (no event details) for the scheduling picker. Empty when no calendar is connected. */
export async function getMyBusyTimes(fromIso: string, toIso: string): Promise<BusyRange[]> {
  const userId = await requireUserId();
  const from = new Date(fromIso);
  const to = new Date(toIso);
  if (Number.isNaN(from.getTime()) || Number.isNaN(to.getTime()) || to.getTime() - from.getTime() > 31 * 86_400_000) return [];
  const rows = await db
    .select()
    .from(calendarConnections)
    .where(and(eq(calendarConnections.userId, userId), eq(calendarConnections.status, "active")));
  const out: BusyRange[] = [];
  for (const c of rows) {
    try {
      out.push(...(await withToken(c, (t) => busyRanges(c.provider, t, from, to))));
    } catch (e) {
      if (!(e instanceof CalendarAuthError)) console.warn("free/busy failed", c.provider, e);
    }
  }
  return out;
}
