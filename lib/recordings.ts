import "server-only";
import { randomUUID } from "node:crypto";

import { and, asc, eq, gte, inArray, isNull, lte, or, sql } from "drizzle-orm";

import { committedSeconds, EntitlementError, monthStart, poolOf, recordingPool } from "@/lib/billing/entitlements";
import { db } from "@/lib/db";
import type { Database } from "@/lib/db/client";
import { meetings, recordingFiles, recordings, recordingUsage, type Meeting, type Recording, type RecordingUsage } from "@/lib/db/schema";
import { streamCall, streamStatus } from "@/lib/stream-client";

/**
 * The life of a recording take and what it costs its owner's allowance.
 *
 *  start   reserves time in the ledger (recording_usage) under a lock on the
 *          owner, then asks Stream to record. The reservation is the most the
 *          take may run: what is left of the allowance, or of the call.
 *  stop    by a host, at the end of the call, or when the reservation runs
 *          out. The unused part of the reservation is free again at once.
 *  files   attach to their take by Stream's egress id (webhooks) or by time
 *          (recovery, where Stream lists files without it). The final charge
 *          is the length of the files.
 *
 * Stream has no "stop recording at" setting, so something has to call it when
 * a reservation runs out: any participant's page asks the server to check at
 * that moment (meetingLimitsFor in lib/meeting-limits.ts), webhooks for the
 * call check too, and the scheduled job is the backstop. Whatever ran is
 * charged, over the reservation or not.
 *
 * Every step can be repeated: a retried webhook or an overlapping job finds
 * its work done and changes nothing.
 */

const MINUTE = 60_000;
/** Less than this left isn't worth starting. */
const MIN_TAKE_S = 60;
/** Stream confirms a start within seconds; after this it isn't coming. */
const START_TIMEOUT_MS = 10 * MINUTE;
/** Files usually arrive minutes after a stop. Past this, a take with none has failed. */
const PROCESSING_TIMEOUT_MS = 6 * 60 * MINUTE;
/** Stream cuts long recordings into files of up to two hours, so a file this long may not be the last. */
const SPLIT_S = 7000;
const CLOCK_SLACK_MS = MINUTE;

type Tx = Pick<Database, "select" | "insert" | "update" | "delete" | "execute">;
type MeetingRef = Pick<Meeting, "id" | "workspaceId" | "createdBy">;

export class RecordingError extends Error {}

const lock = (tx: Tx, key: string) => tx.execute(sql`SELECT pg_advisory_xact_lock(hashtextextended(${key}, 0))`);
const seconds = (from: Date, to: Date) => Math.max(0, Math.round((to.getTime() - from.getTime()) / 1000));
const OPEN: RecordingUsage["status"][] = ["reserved", "active"];

async function openUsage(meetingId: string): Promise<RecordingUsage | null> {
  const [u] = await db.select().from(recordingUsage).where(and(eq(recordingUsage.meetingId, meetingId), inArray(recordingUsage.status, OPEN)));
  return u ?? null;
}

/** Is Stream recording this call? Throws when Stream can't say. */
async function isRecording(meetingId: string): Promise<boolean> {
  try {
    return (await streamCall(meetingId).get()).call.recording === true;
  } catch (e) {
    if (streamStatus(e) === 404) return false; // the call no longer exists
    throw e;
  }
}

// ——— start ———

/** The caller has already checked the person's role. `maxSeconds`: what is left of the call itself. */
export async function startTake(meeting: MeetingRef, maxSeconds: number): Promise<void> {
  // A take left open by a lost webhook would block this one, so check it with Stream first.
  const stale = await openUsage(meeting.id);
  if (stale) {
    await checkTake(stale).catch((e) => {
      console.error("recording check failed", meeting.id, e);
      throw new RecordingError("The recording service isn't answering. Try again in a moment.");
    });
  }

  const pool = await recordingPool(meeting);
  const id = randomUUID();
  try {
    await db.transaction(async (tx) => {
      await lock(tx, `recording-pool:${pool.owner.type}:${pool.owner.id}`);
      const [open] = await tx
        .select({ id: recordingUsage.id })
        .from(recordingUsage)
        .where(and(eq(recordingUsage.meetingId, meeting.id), inArray(recordingUsage.status, OPEN)));
      if (open) throw new RecordingError("This meeting is already being recorded.");

      const left = pool.allowanceSeconds - (await committedSeconds(pool, tx));
      if (left < MIN_TAKE_S) {
        const whose = pool.owner.type === "workspace" ? "workspace" : "account";
        const [other] = await tx
          .select({ id: recordingUsage.id })
          .from(recordingUsage)
          .where(and(eq(recordingUsage.ownerType, pool.owner.type), eq(recordingUsage.ownerId, pool.owner.id), inArray(recordingUsage.status, OPEN)))
          .limit(1);
        throw new EntitlementError(
          "recording_hours",
          other
            ? `Another recording in progress is using the rest of this ${whose}'s ${pool.allowanceSeconds / 3600} recording hours. What it doesn't use is free again when it stops.`
            : `This ${whose} has used its ${pool.allowanceSeconds / 3600} recording hours for this month.`,
          pool.owner
        );
      }
      const reserved = Math.min(left, Math.max(MIN_TAKE_S, Math.floor(maxSeconds)));
      const now = new Date();
      await tx.insert(recordings).values({ id, meetingId: meeting.id, status: "processing", createdAt: now });
      await tx.insert(recordingUsage).values({
        id,
        ownerType: pool.owner.type,
        ownerId: pool.owner.id,
        meetingId: meeting.id,
        reservedSeconds: reserved,
        requestedAt: now,
        authorisedUntil: new Date(now.getTime() + reserved * 1000),
      });
    });
  } catch (e) {
    // Two starts drawing on different allowances at the same instant: the unique index lets one through.
    if (uniqueViolation(e)) throw new RecordingError("This meeting is already being recorded.");
    throw e;
  }

  try {
    await streamCall(meeting.id).startRecording();
  } catch (e) {
    console.error("start recording failed", meeting.id, e);
    const refused = (streamStatus(e) ?? 0) >= 400 && (streamStatus(e) ?? 0) < 500;
    const live = await isRecording(meeting.id).catch(() => null);
    if (live) return; // it did start (or already was): the reservation stands and Stream's webhook fills in the rest
    if (live === null && !refused) {
      // Stream may yet start it. Keep the time reserved; the scheduled check settles it either way.
      throw new RecordingError("Stream didn't answer in time. If recording starts, everyone will see it's on.");
    }
    if (!refused) await streamCall(meeting.id).stopRecording().catch(() => {}); // a late start mustn't run unnoticed
    await releaseUnstarted(id);
    throw new RecordingError("Recording couldn't start. Try again in a moment.");
  }
}

function uniqueViolation(e: unknown): boolean {
  for (let x = e as { code?: string; cause?: unknown } | undefined; x; x = x.cause as typeof x) if (x.code === "23505") return true;
  return false;
}

/** A start that never happened leaves no recording and costs nothing. Does nothing once Stream has confirmed the take. */
async function releaseUnstarted(id: string): Promise<void> {
  await db.transaction(async (tx) => {
    const released = await tx
      .update(recordingUsage)
      .set({ status: "released", usedSeconds: 0, stoppedAt: new Date(), stopReason: "never_started" })
      .where(and(eq(recordingUsage.id, id), eq(recordingUsage.status, "reserved")))
      .returning({ id: recordingUsage.id });
    if (released.length) await tx.delete(recordings).where(and(eq(recordings.id, id), isNull(recordings.egressId)));
  });
}

// ——— finding the take an event belongs to ———

/** By Stream's id for the take. Older rows kept it in streamRecordingId until their file arrived. */
async function takeByEgress(tx: Tx, meetingId: string, egressId: string): Promise<Recording | null> {
  const [r] = await tx
    .select()
    .from(recordings)
    .where(and(eq(recordings.meetingId, meetingId), or(eq(recordings.egressId, egressId), eq(recordings.streamRecordingId, egressId))));
  return r ?? null;
}

/** The take requested through Syntra that Stream is only now naming: the one asked for just before `at`. */
async function unnamedTake(tx: Tx, meetingId: string, at: Date): Promise<Recording | null> {
  const [r] = await tx
    .select({ r: recordings })
    .from(recordings)
    .innerJoin(recordingUsage, eq(recordingUsage.id, recordings.id))
    .where(
      and(
        eq(recordings.meetingId, meetingId),
        isNull(recordings.egressId),
        isNull(recordings.streamRecordingId),
        lte(recordings.createdAt, new Date(at.getTime() + CLOCK_SLACK_MS)),
        gte(recordings.createdAt, new Date(at.getTime() - START_TIMEOUT_MS)),
        sql`NOT EXISTS (SELECT 1 FROM ${recordingFiles} WHERE ${recordingFiles.recordingId} = ${recordings.id})`
      )
    )
    .orderBy(sql`${recordings.createdAt} > ${at.toISOString()}::timestamptz`, sql`abs(extract(epoch from (${recordings.createdAt} - ${at.toISOString()}::timestamptz)))`)
    .limit(1);
  return r?.r ?? null;
}

/** For the end of a take: found by its id, else the unnamed one that fits, which from then on has the id. */
async function endingTake(tx: Tx, meetingId: string, egressId: string, at: Date): Promise<Recording | null> {
  const named = await takeByEgress(tx, meetingId, egressId);
  if (named) return named;
  let take = await unnamedTake(tx, meetingId, at);
  if (!take) {
    // Its "started" event never came, and it has run a while: the meeting's one open take.
    const [open] = await tx
      .select({ r: recordings })
      .from(recordings)
      .innerJoin(recordingUsage, eq(recordingUsage.id, recordings.id))
      .where(and(eq(recordings.meetingId, meetingId), isNull(recordings.egressId), isNull(recordings.streamRecordingId), inArray(recordingUsage.status, OPEN), lte(recordings.createdAt, at)));
    take = open?.r ?? null;
  }
  if (take) await tx.update(recordings).set({ egressId }).where(eq(recordings.id, take.id));
  return take;
}

/** A take Syntra didn't start (or whose record was lost): recorded and charged like any other. */
async function createTake(tx: Tx, meeting: MeetingRef, owner: { type: "user" | "workspace"; id: string }, at: Date, take: Partial<Recording>, usage: Partial<RecordingUsage>): Promise<Recording> {
  const id = randomUUID();
  const [r] = await tx
    .insert(recordings)
    .values({ ...take, id, meetingId: meeting.id, createdAt: at })
    .returning();
  await tx.insert(recordingUsage).values({ ...usage, id, ownerType: owner.type, ownerId: owner.id, meetingId: meeting.id, requestedAt: at });
  return r;
}

const lockMeeting = (tx: Tx, meetingId: string) => lock(tx, `recording-meeting:${meetingId}`);

// ——— what Stream reports ———

export async function takeStarted(meeting: MeetingRef, egressId: string, at: Date): Promise<void> {
  const pool = await recordingPool(meeting);
  const untracked = await db.transaction(async (tx) => {
    await lockMeeting(tx, meeting.id);
    let take = await takeByEgress(tx, meeting.id, egressId);
    if (!take) {
      take = await unnamedTake(tx, meeting.id, at);
      if (take) await tx.update(recordings).set({ egressId, startedAt: at }).where(eq(recordings.id, take.id));
    }
    if (take) {
      await tx
        .update(recordingUsage)
        .set({ status: "active", startedAt: at, authorisedUntil: sql`${at.toISOString()}::timestamptz + make_interval(secs => ${recordingUsage.reservedSeconds})` })
        .where(and(eq(recordingUsage.id, take.id), eq(recordingUsage.status, "reserved")));
      return null;
    }
    // Started some other way. It gets what is left of the allowance, which may be nothing.
    // A take still open here has ended, or Stream couldn't have started this one.
    await tx
      .update(recordingUsage)
      .set({ status: "stopped", stoppedAt: at, stopReason: "superseded", usedSeconds: sql`GREATEST(0, EXTRACT(EPOCH FROM (${at.toISOString()}::timestamptz - COALESCE(${recordingUsage.startedAt}, ${recordingUsage.requestedAt}))))::int` })
      .where(and(eq(recordingUsage.meetingId, meeting.id), inArray(recordingUsage.status, OPEN)));
    await lock(tx, `recording-pool:${pool.owner.type}:${pool.owner.id}`);
    const left = Math.max(0, pool.allowanceSeconds - (await committedSeconds(pool, tx)));
    const created = await createTake(tx, meeting, pool.owner, at, { egressId, startedAt: at }, { status: "active", startedAt: at, reservedSeconds: left, authorisedUntil: new Date(at.getTime() + left * 1000) });
    return left < MIN_TAKE_S ? created.id : null;
  });
  if (untracked) await stopTake(untracked, "allowance");
}

export async function takeStopped(meeting: MeetingRef, egressId: string, at: Date): Promise<string | null> {
  const id = await db.transaction(async (tx) => {
    await lockMeeting(tx, meeting.id);
    const take = await endingTake(tx, meeting.id, egressId, at);
    if (!take) return null;
    await closeUsage(tx, take.id, at, "stopped", true);
    return take.id;
  });
  return id && (await refreshTake(id)) === "ready" ? id : null;
}

/** Only a take without a single file has failed; one with files keeps them. */
export async function takeFailed(meeting: MeetingRef, egressId: string, at: Date): Promise<void> {
  const pool = await recordingPool(meeting);
  const id = await db.transaction(async (tx) => {
    await lockMeeting(tx, meeting.id);
    const take = await endingTake(tx, meeting.id, egressId, at);
    if (!take) {
      await createTake(tx, meeting, pool.owner, at, { egressId, status: "failed" }, { status: "released", stopReason: "failed" });
      return null;
    }
    await closeUsage(tx, take.id, at, "failed", false);
    if (!(await failIfEmpty(tx, take.id))) return take.id;
    return null;
  });
  if (id) await refreshTake(id);
}

export type StreamFile = { session_id: string; filename: string; url?: string | null; start_time?: string | Date | null; end_time?: string | Date | null };

const date = (v: string | Date | null | undefined): Date | null => {
  const d = v ? new Date(v) : null;
  return d && !Number.isNaN(d.getTime()) ? d : null;
};

/**
 * Files one file under its take. Returns the take when it is ready to watch.
 * `egressId` is known for webhooks; Stream's file list doesn't include it, so
 * there the file goes to the take that was running when it started.
 */
export async function addFile(meeting: MeetingRef, file: StreamFile, egressId?: string): Promise<{ id: string; becameReady: boolean } | null> {
  const start = date(file.start_time);
  const end = date(file.end_time);
  const durationS = start && end && end > start ? seconds(start, end) : null;
  const at = start ?? end ?? new Date();
  const pool = await recordingPool(meeting);

  const takeId = await db.transaction(async (tx) => {
    await lockMeeting(tx, meeting.id);
    const [known] = await tx
      .select()
      .from(recordingFiles)
      .where(and(eq(recordingFiles.meetingId, meeting.id), eq(recordingFiles.sessionId, file.session_id), eq(recordingFiles.filename, file.filename)));
    if (known) return known.deletedAt ? null : known.recordingId;

    let take = egressId ? await takeByEgress(tx, meeting.id, egressId) : null;
    if (!take) take = (await legacyTake(tx, meeting.id, file)) ?? (egressId ? null : await takeRunningAt(tx, meeting.id, at)) ?? (await unnamedTake(tx, meeting.id, at));
    if (take?.deletedAt) return null; // already removed by retention; Stream just hasn't dropped it yet
    if (!take) take = await createTake(tx, meeting, pool.owner, at, { egressId, startedAt: start }, { status: "stopped", startedAt: start, stoppedAt: end ?? at, stopReason: "recovered" });
    else if (egressId && !take.egressId) await tx.update(recordings).set({ egressId }).where(eq(recordings.id, take.id));

    await tx.insert(recordingUsage).values({ id: take.id, ownerType: pool.owner.type, ownerId: pool.owner.id, meetingId: meeting.id, status: "stopped", requestedAt: take.createdAt, startedAt: start, stoppedAt: end ?? at, stopReason: "recovered" }).onConflictDoNothing();
    await tx.insert(recordingFiles).values({ recordingId: take.id, meetingId: meeting.id, sessionId: file.session_id, filename: file.filename, startedAt: start, endedAt: end, durationS }).onConflictDoNothing();
    await tx
      .update(recordings)
      .set({ url: sql`COALESCE(${recordings.url}, ${file.url ?? null})`, startedAt: sql`COALESCE(${recordings.startedAt}, ${start?.toISOString() ?? null}::timestamptz)` })
      .where(eq(recordings.id, take.id));
    // A file shorter than a full part is the end of the take, even if the "stopped" event never came.
    if (durationS === null || durationS < SPLIT_S) await closeUsage(tx, take.id, end ?? new Date(), "file_arrived", false);
    // Marked failed or given up on earlier, but here it is.
    await tx.update(recordingUsage).set({ status: "stopped", stoppedAt: sql`COALESCE(${recordingUsage.stoppedAt}, now())` }).where(and(eq(recordingUsage.id, take.id), eq(recordingUsage.status, "released")));
    return take.id;
  });
  if (!takeId) return null;
  const [before] = await db.select({ status: recordings.status }).from(recordings).where(eq(recordings.id, takeId));
  return (await refreshTake(takeId)) === "ready" ? { id: takeId, becameReady: before?.status !== "ready" } : null;
}

/** A row from before takes had files: it names its file only through the stored URL. */
async function legacyTake(tx: Tx, meetingId: string, file: StreamFile): Promise<Recording | null> {
  const rows = await tx.select().from(recordings).where(and(eq(recordings.meetingId, meetingId), eq(recordings.streamRecordingId, file.session_id)));
  return rows.find((r) => legacyFileMatches(r, file)) ?? null;
}

export const legacyFileMatches = (r: Pick<Recording, "streamRecordingId" | "url">, file: StreamFile) =>
  r.streamRecordingId === file.session_id && !!r.url && r.url.includes(file.filename);

/** The take that was recording at `at`. Older rows already tied to their one file are left out. */
async function takeRunningAt(tx: Tx, meetingId: string, at: Date): Promise<Recording | null> {
  const rows = await tx
    .select()
    .from(recordings)
    .where(and(eq(recordings.meetingId, meetingId), or(isNull(recordings.streamRecordingId), isNull(recordings.url))));
  const fits = rows
    .map((r) => ({ r, offset: at.getTime() - (r.startedAt ?? r.createdAt).getTime() }))
    .filter(({ r, offset }) => offset >= -CLOCK_SLACK_MS && (!r.endedAt || at.getTime() <= r.endedAt.getTime() + 15_000));
  // A first file starts with its take; a later part starts well inside it. So: the nearest start, else the latest one before.
  const near = fits.filter((f) => Math.abs(f.offset) <= CLOCK_SLACK_MS).sort((x, y) => Math.abs(x.offset) - Math.abs(y.offset));
  return (near[0] ?? fits.sort((x, y) => x.offset - y.offset)[0])?.r ?? null;
}

// ——— accounting ———

/**
 * The take is over at `at`: charge the time on the clock until its files say
 * exactly. `exact` (Stream's own stop time) also corrects an earlier estimate.
 */
async function closeUsage(tx: Tx, id: string, at: Date, reason: string, exact: boolean): Promise<void> {
  const iso = at.toISOString();
  await tx
    .update(recordingUsage)
    .set({
      status: "stopped",
      stoppedAt: at,
      stopReason: sql`COALESCE(${recordingUsage.stopReason}, ${reason})`,
      usedSeconds: sql`GREATEST(0, EXTRACT(EPOCH FROM (${iso}::timestamptz - COALESCE(${recordingUsage.startedAt}, ${recordingUsage.requestedAt}))))::int`,
    })
    .where(and(eq(recordingUsage.id, id), inArray(recordingUsage.status, exact ? [...OPEN, "stopped"] : OPEN)));
}

/** Marks a take with no files failed and gives its time back. False if it has files. */
async function failIfEmpty(tx: Tx, id: string): Promise<boolean> {
  const failed = await tx
    .update(recordings)
    .set({ status: "failed" })
    .where(and(eq(recordings.id, id), eq(recordings.status, "processing"), sql`NOT EXISTS (SELECT 1 FROM ${recordingFiles} WHERE ${recordingFiles.recordingId} = ${recordings.id})`))
    .returning({ id: recordings.id });
  if (!failed.length) return false;
  await tx.update(recordingUsage).set({ status: "released", usedSeconds: 0 }).where(eq(recordingUsage.id, id));
  return true;
}

/** Recomputes a take from its files. The result depends only on what is stored, so repeating it changes nothing. */
async function refreshTake(id: string): Promise<Recording["status"] | null> {
  return db.transaction(async (tx) => {
    const [take] = await tx.select().from(recordings).where(eq(recordings.id, id)).for("update");
    const [usage] = await tx.select().from(recordingUsage).where(eq(recordingUsage.id, id)).for("update");
    if (!take || !usage) return take?.status ?? null;
    const files = await tx.select().from(recordingFiles).where(eq(recordingFiles.recordingId, id));
    if (!files.length || !usage.stoppedAt || OPEN.includes(usage.status)) return take.status;

    const total = files.reduce((n, f) => n + (f.durationS ?? 0), 0);
    const lastEnd = files.reduce<Date | null>((d, f) => (f.endedAt && (!d || f.endedAt > d) ? f.endedAt : d), null);
    const measured = files.every((f) => f.durationS !== null);
    // Our own late guess at the stop time mustn't outweigh the files; Stream's stop time tells us whether more are coming.
    const guessed = usage.stopReason === "inferred";
    const waited = Date.now() - usage.stoppedAt.getTime() > PROCESSING_TIMEOUT_MS;
    const complete = guessed || waited || total >= usage.usedSeconds - 120;
    const used = measured && complete ? total : Math.max(usage.usedSeconds, total);

    await tx.update(recordingUsage).set({ usedSeconds: used, status: complete ? "settled" : "stopped" }).where(eq(recordingUsage.id, id));
    await tx
      .update(recordings)
      .set({ status: "ready", readyAt: take.readyAt ?? new Date(), durationS: measured ? total : take.durationS, endedAt: lastEnd ?? usage.stoppedAt })
      .where(eq(recordings.id, id));
    return "ready" as const;
  });
}

// ——— stop ———

/** Stops a take at Stream and closes it. False when Stream couldn't be told; the scheduled check tries again. */
export async function stopTake(id: string, reason: string): Promise<boolean> {
  const [u] = await db.select().from(recordingUsage).where(eq(recordingUsage.id, id));
  if (!u || !OPEN.includes(u.status)) return true;
  try {
    await streamCall(u.meetingId).stopRecording();
  } catch (e) {
    // Refused because nothing is recording is as good as stopped.
    const live = await isRecording(u.meetingId).catch(() => true);
    if (live) {
      console.error("stop recording failed", u.meetingId, e);
      return false;
    }
  }
  await db.transaction((tx) => closeUsage(tx, id, new Date(), reason, false));
  await refreshTake(id);
  return true;
}

/** Stops whatever is being recorded in a meeting, tracked or not. */
export async function stopRecordingIn(meetingId: string, reason: string): Promise<boolean> {
  const open = await openUsage(meetingId);
  if (open) return stopTake(open.id, reason);
  if (!(await isRecording(meetingId))) return true;
  await streamCall(meetingId).stopRecording();
  return true;
}

/** Seconds until the running take has to stop, stopping it now if that moment has passed. Null when nothing is recording. */
export async function enforceTake(meetingId: string): Promise<number | null> {
  const u = await openUsage(meetingId);
  if (!u?.authorisedUntil) return null;
  const left = Math.ceil((u.authorisedUntil.getTime() - Date.now()) / 1000);
  if (left > 0) return left;
  await stopTake(u.id, "allowance");
  return 0;
}

// ——— recovery ———

/** Asks Stream for a meeting's files and files each one. Throws when Stream can't be reached. */
export async function recoverFiles(meeting: MeetingRef): Promise<{ found: number; ready: string[] }> {
  let files: StreamFile[] = [];
  try {
    files = (await streamCall(meeting.id).listRecordings()).recordings ?? [];
  } catch (e) {
    if (streamStatus(e) !== 404) throw e;
  }
  const ready: string[] = [];
  for (const f of files) {
    const r = await addFile(meeting, f);
    if (r?.becameReady) ready.push(r.id);
  }
  return { found: files.length, ready };
}

/** Brings one unsettled take in line with Stream. Returns takes that became ready. */
export async function checkTake(u: RecordingUsage): Promise<string[]> {
  await db.update(recordingUsage).set({ checkedAt: new Date() }).where(eq(recordingUsage.id, u.id));
  const [meeting] = await db.select().from(meetings).where(eq(meetings.id, u.meetingId));
  const now = Date.now();

  if (OPEN.includes(u.status)) {
    if (await isRecording(u.meetingId)) {
      if (u.status === "reserved") await db.update(recordingUsage).set({ status: "active", startedAt: u.requestedAt }).where(and(eq(recordingUsage.id, u.id), eq(recordingUsage.status, "reserved")));
      // The allowance may have shrunk since the start: a downgrade, fewer seats, a plan that ended.
      const pool = await poolOf({ type: u.ownerType, id: u.ownerId });
      const left = pool.allowanceSeconds - (await committedSeconds(pool, db, u.id));
      const ran = seconds(u.startedAt ?? u.requestedAt, new Date(now));
      if (!meeting || (u.authorisedUntil && u.authorisedUntil.getTime() <= now) || ran >= left) await stopTake(u.id, meeting ? "allowance" : "meeting_deleted");
      return [];
    }
    if (u.status === "reserved") {
      if (now - u.requestedAt.getTime() < START_TIMEOUT_MS) return []; // Stream may still be starting it
      const ready = meeting ? (await recoverFiles(meeting)).ready : [];
      if (!ready.includes(u.id)) await releaseUnstarted(u.id);
      return ready;
    }
    // It stopped and we weren't told.
    await db.transaction((tx) => closeUsage(tx, u.id, new Date(Math.min(now, u.authorisedUntil?.getTime() ?? now)), "inferred", false));
  }

  if (!meeting) {
    await db.update(recordingUsage).set({ status: "settled" }).where(and(eq(recordingUsage.id, u.id), eq(recordingUsage.status, "stopped")));
    return [];
  }
  const { ready } = await recoverFiles(meeting);
  await refreshTake(u.id);
  const stoppedAt = u.stoppedAt?.getTime() ?? now;
  if (now - stoppedAt > PROCESSING_TIMEOUT_MS) await db.transaction((tx) => failIfEmpty(tx, u.id));
  return ready;
}

/** Rows from before the ledger existed: this month's still count, and anything left "processing" gets checked. */
async function adoptEarlierTakes(): Promise<void> {
  const rows = await db
    .select({ r: recordings, workspaceId: meetings.workspaceId, createdBy: meetings.createdBy })
    .from(recordings)
    .innerJoin(meetings, eq(meetings.id, recordings.meetingId))
    .leftJoin(recordingUsage, eq(recordingUsage.id, recordings.id))
    .where(and(isNull(recordingUsage.id), or(gte(recordings.createdAt, monthStart()), eq(recordings.status, "processing"))))
    .limit(50);
  for (const { r, ...m } of rows) {
    const { owner } = await recordingPool(m);
    await db
      .insert(recordingUsage)
      .values({
        id: r.id,
        ownerType: owner.type,
        ownerId: owner.id,
        meetingId: r.meetingId,
        status: r.status === "ready" ? "settled" : r.status === "failed" ? "released" : "stopped",
        usedSeconds: r.status === "ready" ? r.durationS ?? 0 : 0,
        requestedAt: r.createdAt,
        startedAt: r.createdAt,
        stoppedAt: r.createdAt,
        stopReason: "inferred",
      })
      .onConflictDoNothing();
  }
}

/**
 * Scheduled: every take that isn't settled, longest-unchecked first. Stops
 * recordings past their allowance, recovers files whose webhook was lost, and
 * fails takes that never produced one.
 */
export async function checkOpenTakes(onReady: (takeId: string) => Promise<void>, budgetMs = 8000): Promise<{ checked: number; ready: number; errors: number }> {
  const until = Date.now() + budgetMs;
  await adoptEarlierTakes();
  const rows = await db
    .select()
    .from(recordingUsage)
    .where(inArray(recordingUsage.status, ["reserved", "active", "stopped"]))
    // Running recordings first: they are the ones that cost something.
    .orderBy(sql`${recordingUsage.status} = 'stopped'`, sql`${recordingUsage.checkedAt} ASC NULLS FIRST`, asc(recordingUsage.requestedAt))
    .limit(25);
  let checked = 0;
  let ready = 0;
  let errors = 0;
  for (const u of rows) {
    if (Date.now() > until) break;
    try {
      for (const id of await checkTake(u)) {
        ready++;
        await onReady(id);
      }
      checked++;
    } catch (e) {
      errors++;
      console.error("recording check failed", u.id, e);
    }
  }
  return { checked, ready, errors };
}
