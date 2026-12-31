import "server-only";
import { and, asc, eq, isNotNull, isNull, lt, lte, or, sql } from "drizzle-orm";

import { meetingPlan } from "@/lib/billing/entitlements";
import { PLANS } from "@/lib/billing/plans";
import { db } from "@/lib/db";
import type { Database } from "@/lib/db/client";
import { meetings, meetingSeats, type Meeting } from "@/lib/db/schema";
import { enforceTake, stopRecordingIn } from "@/lib/recordings";
import { kickFromCall, streamCall, streamStatus } from "@/lib/stream-client";

/**
 * How many people a call holds and how long it runs, decided on the server.
 *
 * People: pressing Join takes a seat (meeting_seats) under a lock on the
 * meeting; leaving frees it. Only people in the call count, guests and the
 * host included. Stream holds the same cap (max_participants), so a client
 * that skips Syntra and joins Stream directly still meets it.
 *
 * Time: a run starts with the first session and survives gaps of up to
 * SESSION_GAP_MS, so emptying the room for a moment doesn't restart the six
 * hours. Stream ends ordinary calls itself (max_duration_seconds). It would
 * mark a personal room ended for good, and doesn't document a way to reopen
 * one, so personal rooms are emptied by Syntra instead: when anyone's page
 * reports the time is up, when someone joins too late, or by the scheduled job.
 */

/** The same on every plan (lib/billing/plans.ts). */
export const MAX_MEETING_SECONDS = PLANS.free.limits.maxMeetingDurationMinutes * 60;
/** An empty room for longer than this is a new meeting. */
export const SESSION_GAP_MS = 15 * 60_000;
const SEAT_HOLD_MS = 90_000;
/** Stream's participant list can lag a join or leave by a little. */
const SETTLE_MS = 30_000;

type Tx = Pick<Database, "select" | "insert" | "update" | "delete" | "execute">;

// ——— the clock ———

export async function noteSessionStarted(meetingId: string, sessionId: string | null, startedAt: Date): Promise<void> {
  const at = sql`${startedAt.toISOString()}::timestamptz`;
  const gap = sql`make_interval(secs => ${SESSION_GAP_MS / 1000})`;
  await db
    .update(meetings)
    .set({
      startedAt: sql`COALESCE(${meetings.startedAt}, ${at})`,
      // People are in it again, so it isn't over.
      endedAt: sql`CASE WHEN ${meetings.endedAt} < ${at} THEN NULL ELSE ${meetings.endedAt} END`,
      sessionId: sql`COALESCE(${sessionId}, ${meetings.sessionId})`,
      sessionStartedAt: sql`CASE
        WHEN ${meetings.sessionStartedAt} IS NULL THEN ${at}
        WHEN ${meetings.sessionEndedAt} IS NOT NULL AND ${at} > ${meetings.sessionEndedAt} + ${gap} THEN ${at}
        WHEN ${at} > ${meetings.sessionStartedAt} + make_interval(secs => ${MAX_MEETING_SECONDS}) + ${gap} AND ${meetings.sessionEndedAt} IS NULL THEN ${at}
        ELSE ${meetings.sessionStartedAt} END`,
      sessionEndedAt: null,
    })
    // An event delivered late, about a session already known to be over, changes nothing.
    .where(and(eq(meetings.id, meetingId), or(isNull(meetings.sessionEndedAt), lt(meetings.sessionEndedAt, startedAt))));
}

export async function noteSessionEnded(meetingId: string, sessionId: string | null, endedAt: Date): Promise<boolean> {
  const rows = await db
    .update(meetings)
    .set({ endedAt: sql`COALESCE(${meetings.endedAt}, ${endedAt.toISOString()}::timestamptz)`, sessionEndedAt: sql`COALESCE(${meetings.sessionEndedAt}, ${endedAt.toISOString()}::timestamptz)` })
    // The end of an earlier session, delivered after the next one began, isn't the end of this one.
    .where(and(eq(meetings.id, meetingId), sessionId ? or(isNull(meetings.sessionId), eq(meetings.sessionId, sessionId)) : undefined))
    .returning({ id: meetings.id });
  if (rows.length) await db.delete(meetingSeats).where(and(eq(meetingSeats.meetingId, meetingId), lte(meetingSeats.updatedAt, endedAt)));
  return rows.length > 0;
}

/** When the current run has to end, or null if a join now would start a new one. */
export function runEndsAt(m: Pick<Meeting, "sessionStartedAt" | "sessionEndedAt">, now = Date.now()): Date | null {
  if (!m.sessionStartedAt) return null;
  if (m.sessionEndedAt && now - m.sessionEndedAt.getTime() > SESSION_GAP_MS) return null;
  return new Date(m.sessionStartedAt.getTime() + MAX_MEETING_SECONDS * 1000);
}

/** Seconds a call can still run. */
export const secondsLeft = (m: Pick<Meeting, "sessionStartedAt" | "sessionEndedAt">, now = Date.now()): number => {
  const end = runEndsAt(m, now);
  return end ? Math.floor((end.getTime() - now) / 1000) : MAX_MEETING_SECONDS;
};

/**
 * Ends a call that has reached the limit, and its recording. The first caller
 * does the work; if Stream can't be reached the claim is undone, so the next
 * check tries again.
 */
export async function endAtLimit(m: Pick<Meeting, "id" | "isPersonalRoom">): Promise<boolean> {
  const now = new Date();
  const claimed = await db
    .update(meetings)
    .set({ sessionEndedAt: now })
    .where(and(eq(meetings.id, m.id), isNull(meetings.sessionEndedAt), lt(meetings.sessionStartedAt, new Date(now.getTime() - MAX_MEETING_SECONDS * 1000 + 1000))))
    .returning({ sessionId: meetings.sessionId });
  if (!claimed.length) return false;
  try {
    let people: string[] = [];
    try {
      const { call } = await streamCall(m.id).get({ members_limit: 1 });
      if (call.session && !call.session.ended_at) people = [...new Set(call.session.participants.map((p) => p.user.id))];
    } catch (e) {
      if (streamStatus(e) !== 404) throw e;
    }
    if (people.length) {
      if (!(await stopRecordingIn(m.id, "meeting_limit"))) throw new Error("recording still running");
      if (m.isPersonalRoom) await Promise.all(people.map((id) => kickFromCall(m.id, id)));
      else await streamCall(m.id).end();
    }
    await noteSessionEnded(m.id, claimed[0].sessionId, now);
    return true;
  } catch (e) {
    await db.update(meetings).set({ sessionEndedAt: null }).where(and(eq(meetings.id, m.id), eq(meetings.sessionEndedAt, now)));
    throw e;
  }
}

/** Scheduled: calls past the limit that nothing else ended. */
export async function endOverdueMeetings(): Promise<{ ended: number; errors: number }> {
  const due = await db
    .select({ id: meetings.id, isPersonalRoom: meetings.isPersonalRoom })
    .from(meetings)
    .where(and(isNotNull(meetings.sessionStartedAt), isNull(meetings.sessionEndedAt), lt(meetings.sessionStartedAt, new Date(Date.now() - MAX_MEETING_SECONDS * 1000))))
    .orderBy(asc(meetings.sessionStartedAt))
    .limit(10);
  let ended = 0;
  let errors = 0;
  for (const m of due) {
    try {
      if (await endAtLimit(m)) ended++;
    } catch (e) {
      errors++;
      console.error("ending an overdue meeting failed", m.id, e);
    }
  }
  return { ended, errors };
}

// ——— seats ———

const lockSeats = (tx: Tx, meetingId: string) => tx.execute(sql`SELECT pg_advisory_xact_lock(hashtextextended(${`meeting-seats:${meetingId}`}, 0))`);
const taken = sql`(jsonb_array_length(${meetingSeats.sessions}) > 0 OR ${meetingSeats.heldUntil} > now())`;

export type LiveParticipant = { user: { id: string }; user_session_id: string };

/** Everyone in the call according to Stream; null when its list may be cut short. */
function wholeList(session: { participants: LiveParticipant[]; participants_count_by_role?: Record<string, number> } | undefined): LiveParticipant[] | null {
  if (!session) return [];
  const total = Object.values(session.participants_count_by_role ?? {}).reduce((a, b) => a + b, 0);
  return session.participants.length >= total ? session.participants : null;
}

export async function seatsTaken(meetingId: string): Promise<number> {
  const [r] = await db.select({ n: sql<number>`count(*)::int` }).from(meetingSeats).where(and(eq(meetingSeats.meetingId, meetingId), taken));
  return Number(r?.n ?? 0);
}

/**
 * Takes a seat for someone about to join. Stream's own list of who is in the
 * call corrects ours first, so a "left" event that never came can't keep a
 * seat occupied.
 */
export async function takeSeat(meetingId: string, userId: string, limit: number, session?: Parameters<typeof wholeList>[0]): Promise<boolean> {
  const live = wholeList(session);
  return db.transaction(async (tx) => {
    await lockSeats(tx, meetingId);
    const rows = await tx.select().from(meetingSeats).where(eq(meetingSeats.meetingId, meetingId));
    const now = Date.now();
    const present = new Map<string, string[]>();
    for (const p of live ?? session?.participants ?? []) present.set(p.user.id, [...(present.get(p.user.id) ?? []), p.user_session_id]);

    const occupied = new Set(present.keys());
    for (const r of rows) {
      const held = !!r.heldUntil && r.heldUntil.getTime() > now;
      const settling = r.sessions.length > 0 && now - r.updatedAt.getTime() < SETTLE_MS;
      if (present.has(r.userId)) continue;
      if (held || settling || (!live && r.sessions.length > 0)) occupied.add(r.userId);
      else await tx.delete(meetingSeats).where(and(eq(meetingSeats.meetingId, meetingId), eq(meetingSeats.userId, r.userId)));
    }
    occupied.delete(userId); // someone already in, on another device or reconnecting, keeps their place
    if (occupied.size >= limit) return false;

    for (const [id, sessions] of present) {
      await tx.insert(meetingSeats).values({ meetingId, userId: id, sessions }).onConflictDoUpdate({ target: [meetingSeats.meetingId, meetingSeats.userId], set: { sessions } });
    }
    const heldUntil = new Date(now + SEAT_HOLD_MS);
    await tx
      .insert(meetingSeats)
      .values({ meetingId, userId, heldUntil })
      .onConflictDoUpdate({ target: [meetingSeats.meetingId, meetingSeats.userId], set: { heldUntil, updatedAt: new Date() } });
    return true;
  });
}

export async function hasSeat(meetingId: string, userId: string): Promise<boolean> {
  const [r] = await db.select({ userId: meetingSeats.userId }).from(meetingSeats).where(and(eq(meetingSeats.meetingId, meetingId), eq(meetingSeats.userId, userId)));
  return !!r;
}

/**
 * Someone is in the call. Normally they hold a seat already. If they came in
 * without one (straight through Stream) and the call is over its limit, or
 * out of time, they are put out again.
 */
export async function noteJoined(m: Meeting, userId: string, userSessionId: string | null): Promise<void> {
  const { admitted, count } = await db.transaction(async (tx) => {
    await lockSeats(tx, m.id);
    const [mine] = await tx.select().from(meetingSeats).where(and(eq(meetingSeats.meetingId, m.id), eq(meetingSeats.userId, userId)));
    const sessions = [...new Set([...(mine?.sessions ?? []), userSessionId ?? "unknown"])];
    await tx
      .insert(meetingSeats)
      .values({ meetingId: m.id, userId, sessions })
      .onConflictDoUpdate({ target: [meetingSeats.meetingId, meetingSeats.userId], set: { sessions, heldUntil: null, updatedAt: new Date() } });
    const [{ n }] = await tx.select({ n: sql<number>`count(*)::int` }).from(meetingSeats).where(and(eq(meetingSeats.meetingId, m.id), taken));
    return { admitted: !!mine, count: Number(n) };
  });

  const end = runEndsAt(m);
  if (end && end.getTime() <= Date.now()) {
    if (!(await endAtLimit(m))) await kickFromCall(m.id, userId);
    return;
  }
  if (admitted) return;
  const limit = (await meetingPlan(m)).limits.maxParticipants;
  if (count <= limit) return;
  // Ours could be out of date, so Stream has the last word before anyone is removed.
  const { call } = await streamCall(m.id).get({ members_limit: 1 });
  if (new Set((call.session?.participants ?? []).map((p) => p.user.id)).size > limit) await kickFromCall(m.id, userId);
}

export async function noteLeft(meetingId: string, userId: string, userSessionId: string | null): Promise<void> {
  await db.transaction(async (tx) => {
    await lockSeats(tx, meetingId);
    const key = and(eq(meetingSeats.meetingId, meetingId), eq(meetingSeats.userId, userId));
    const [seat] = await tx.select().from(meetingSeats).where(key);
    if (!seat) return;
    const sessions = userSessionId ? seat.sessions.filter((s) => s !== userSessionId && s !== "unknown") : [];
    const held = !!seat.heldUntil && seat.heldUntil.getTime() > Date.now(); // already on the way back in
    if (sessions.length || held) await tx.update(meetingSeats).set({ sessions, updatedAt: new Date() }).where(key);
    else await tx.delete(meetingSeats).where(key);
  });
}

// ——— Stream's own limits ———

type LimitSettings = { max_participants?: number | null; max_participants_exclude_owner?: boolean; max_participants_exclude_roles?: string[]; max_duration_seconds?: number | null };

/** What Stream should hold a call to. The organiser counts too (Stream leaves them out by default). */
export const streamLimits = (maxParticipants: number, durationSeconds: number) => ({
  max_participants: maxParticipants,
  max_participants_exclude_owner: false,
  max_participants_exclude_roles: [] as string[],
  max_duration_seconds: durationSeconds,
});

/** Brings a call's limits up to date: a changed plan, a call made before limits existed, or a run carried on in a new session. */
export async function syncStreamLimits(m: Meeting, maxParticipants: number, current: LimitSettings | undefined, sessionStartedAt: Date | null): Promise<void> {
  const end = runEndsAt(m);
  // Stream counts from the start of its session, which may be later than the start of the run.
  const duration = m.isPersonalRoom ? 0 : end ? Math.max(60, Math.ceil((end.getTime() - (sessionStartedAt?.getTime() ?? Date.now())) / 1000)) : MAX_MEETING_SECONDS;
  const same =
    current?.max_participants === maxParticipants &&
    current?.max_participants_exclude_owner === false &&
    !(current?.max_participants_exclude_roles ?? []).length &&
    Math.abs((current?.max_duration_seconds ?? 0) - duration) <= 60;
  if (!same) await streamCall(m.id).update({ settings_override: { limits: streamLimits(maxParticipants, duration) } });
}

// ——— what a page in the call is told ———

export type LiveLimits = {
  /** Seconds until the call ends; null until its start is known. */
  endsInS: number | null;
  /** Seconds until the recording has to stop; null when nothing is recording. */
  recordingEndsInS: number | null;
};

/** Reads the limits and applies any that have been reached. Safe to call from anyone in the call, any number of times. */
export async function enforceLimits(meetingId: string): Promise<LiveLimits> {
  const [m] = await db.select().from(meetings).where(eq(meetings.id, meetingId));
  if (!m) return { endsInS: null, recordingEndsInS: null };
  const end = runEndsAt(m);
  const endsInS = end ? Math.ceil((end.getTime() - Date.now()) / 1000) : null;
  if (endsInS !== null && endsInS <= 0) {
    await endAtLimit(m);
    return { endsInS: 0, recordingEndsInS: null };
  }
  return { endsInS, recordingEndsInS: await enforceTake(meetingId) };
}
