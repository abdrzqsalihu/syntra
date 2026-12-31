"use server";

import { currentUser } from "@clerk/nextjs/server";
import { and, asc, count, desc, eq, inArray, isNull, ne, or, sql } from "drizzle-orm";

import { upsertUserFromClerk } from "@/lib/clerk-sync";
import { memberCanReadNotes } from "@/lib/notes-access";
import { partCount, playbackUrlFor } from "@/lib/recording-access";
import { db } from "@/lib/db";
import { meetingParticipants, meetings, notes, recordings, tasks, workspaceMembers, workspaces } from "@/lib/db/schema";

/**
 * Read-only, cross-workspace views for the signed-in user: everything they
 * can open, in one list. Access mirrors lib/meeting-continuity-access.ts
 * exactly -- a personal meeting is visible to its creator, a workspace
 * meeting to any member of that (non-deleted) workspace -- so nothing here
 * can surface a meeting its record page would then refuse to show.
 */

export type ActionResult<T> = { ok: true; data: T } | { ok: false; error: "internal_error" };

export type MyMeeting = {
  id: string;
  /** Short public code for links; null for meetings created before codes existed (their id link still resolves). */
  code: string | null;
  title: string;
  workspaceId: string | null;
  workspaceName: string | null;
  createdAt: Date;
  scheduledAt: Date | null;
  startedAt: Date | null;
  endedAt: Date | null;
  cancelledAt: Date | null;
  isMine: boolean;
  participantCount: number;
  recordingCount: number;
  decisionCount: number;
  openTaskCount: number;
  latestDecision: string | null;
};

export type MyRecording = {
  id: string;
  url: string | null;
  /** Files the take is in; a long recording has several. */
  parts: number;
  status: "processing" | "ready" | "failed";
  durationS: number | null;
  createdAt: Date;
  meetingId: string;
  meetingTitle: string;
  meetingStartedAt: Date | null;
  meetingEndedAt: Date | null;
  workspaceId: string | null;
  workspaceName: string | null;
};

export type MyTask = {
  id: string;
  title: string;
  dueAt: Date | null;
  meetingId: string | null;
  meetingTitle: string | null;
  workspaceName: string;
};

async function requireUser() {
  const u = await currentUser();
  if (!u) throw new Error("You need to be signed in");
  await upsertUserFromClerk(db, u);
  return u;
}

async function myWorkspaces(userId: string) {
  return db
    .select({ id: workspaces.id, name: workspaces.name })
    .from(workspaceMembers)
    .innerJoin(workspaces, eq(workspaces.id, workspaceMembers.workspaceId))
    .where(and(eq(workspaceMembers.userId, userId), isNull(workspaces.deletedAt)));
}

function visibleMeetings(userId: string, workspaceIds: string[], includeAttended = false) {
  const personal = and(isNull(meetings.workspaceId), eq(meetings.createdBy, userId));
  // Meetings attended with a Syntra account, outside one's own workspaces (read-only "attendee" access).
  const attended = sql`${meetings.id} IN (SELECT meeting_id FROM meeting_participants WHERE user_id = ${userId})`;
  const own = workspaceIds.length > 0 ? or(personal, inArray(meetings.workspaceId, workspaceIds)) : personal;
  return includeAttended ? or(own, attended) : own;
}

function countMap(rows: { meetingId: string | null; n: number }[]) {
  const m = new Map<string, number>();
  for (const r of rows) if (r.meetingId) m.set(r.meetingId, Number(r.n));
  return m;
}

/** Every meeting the user can open, newest first, with the counts the ledger and Home need. Personal rooms are excluded. */
export async function listMyMeetings(): Promise<ActionResult<MyMeeting[]>> {
  try {
    const user = await requireUser();
    const spaces = await myWorkspaces(user.id);
    const nameOf = new Map(spaces.map((w) => [w.id, w.name]));

    const rows = await db
      .select({
        id: meetings.id,
        title: meetings.title,
        workspaceId: meetings.workspaceId,
        createdAt: meetings.createdAt,
        scheduledAt: meetings.scheduledAt,
        startedAt: meetings.startedAt,
        endedAt: meetings.endedAt,
        cancelledAt: meetings.cancelledAt,
        createdBy: meetings.createdBy,
        code: meetings.code,
        notesVisibility: meetings.notesVisibility,
        notesAccess: meetings.notesAccess,
      })
      .from(meetings)
      .where(and(eq(meetings.isPersonalRoom, false), visibleMeetings(user.id, spaces.map((w) => w.id), true)))
      .orderBy(desc(meetings.createdAt))
      .limit(500);

    const ids = rows.map((r) => r.id);
    if (ids.length === 0) return { ok: true, data: [] };
    // Decisions are notes: only count and quote them where this user may read the notes.
    const readable = rows.filter((r) => memberCanReadNotes(r, user.id)).map((r) => r.id);
    const noteIds = readable.length ? readable : ["__none__"];

    const [participantRows, recordingRows, decisionCountRows, taskRows, decisionRows] = await Promise.all([
      db
        .select({ meetingId: meetingParticipants.meetingId, n: count() })
        .from(meetingParticipants)
        .where(inArray(meetingParticipants.meetingId, ids))
        .groupBy(meetingParticipants.meetingId),
      db
        .select({ meetingId: recordings.meetingId, n: count() })
        .from(recordings)
        .where(and(inArray(recordings.meetingId, ids), ne(recordings.status, "failed"), isNull(recordings.deletedAt)))
        .groupBy(recordings.meetingId),
      db
        .select({ meetingId: notes.meetingId, n: count() })
        .from(notes)
        .where(and(inArray(notes.meetingId, noteIds), eq(notes.type, "decision"), eq(notes.status, "published")))
        .groupBy(notes.meetingId),
      db
        .select({ meetingId: tasks.meetingId, n: count() })
        .from(tasks)
        .where(and(inArray(tasks.meetingId, ids), eq(tasks.status, "open")))
        .groupBy(tasks.meetingId),
      db
        .select({ meetingId: notes.meetingId, body: notes.body })
        .from(notes)
        .where(and(inArray(notes.meetingId, noteIds), eq(notes.type, "decision"), eq(notes.status, "published")))
        .orderBy(desc(notes.createdAt))
        .limit(200),
    ]);

    const participants = countMap(participantRows);
    const recs = countMap(recordingRows);
    const decisions = countMap(decisionCountRows);
    const openTasks = countMap(taskRows);
    const latest = new Map<string, string>();
    for (const d of decisionRows) if (!latest.has(d.meetingId)) latest.set(d.meetingId, d.body);

    return {
      ok: true,
      data: rows.map((r) => ({
        id: r.id,
        code: r.code,
        title: r.title,
        workspaceId: r.workspaceId,
        workspaceName: r.workspaceId ? nameOf.get(r.workspaceId) ?? null : null,
        createdAt: r.createdAt,
        scheduledAt: r.scheduledAt,
        startedAt: r.startedAt,
        endedAt: r.endedAt,
        cancelledAt: r.cancelledAt,
        isMine: r.createdBy === user.id,
        participantCount: participants.get(r.id) ?? 0,
        recordingCount: recs.get(r.id) ?? 0,
        decisionCount: decisions.get(r.id) ?? 0,
        openTaskCount: openTasks.get(r.id) ?? 0,
        latestDecision: latest.get(r.id) ?? null,
      })),
    };
  } catch (e) {
    console.error(e);
    return { ok: false, error: "internal_error" };
  }
}

/** Every recording on a meeting the user can open, newest first. */
export async function listMyRecordings(): Promise<ActionResult<MyRecording[]>> {
  try {
    const user = await requireUser();
    const spaces = await myWorkspaces(user.id);
    const nameOf = new Map(spaces.map((w) => [w.id, w.name]));

    const rows = await db
      .select({
        id: recordings.id,
        url: recordings.url,
        status: recordings.status,
        durationS: recordings.durationS,
        createdAt: recordings.createdAt,
        parts: partCount,
        meetingId: meetings.id,
        meetingTitle: meetings.title,
        meetingStartedAt: meetings.startedAt,
        meetingEndedAt: meetings.endedAt,
        workspaceId: meetings.workspaceId,
      })
      .from(recordings)
      .innerJoin(meetings, eq(meetings.id, recordings.meetingId))
      .where(and(visibleMeetings(user.id, spaces.map((w) => w.id)), isNull(recordings.deletedAt)))
      .orderBy(desc(recordings.createdAt))
      .limit(300);

    return {
      ok: true,
      // url is the Syntra playback path (access-checked, fresh Stream URL), never the stored Stream link.
      data: rows.map((r) => ({ ...r, url: playbackUrlFor(r), workspaceName: r.workspaceId ? nameOf.get(r.workspaceId) ?? null : null })),
    };
  } catch (e) {
    console.error(e);
    return { ok: false, error: "internal_error" };
  }
}

/** Open tasks assigned to the user across their workspaces, soonest due first. */
export async function listMyOpenTasks(): Promise<ActionResult<MyTask[]>> {
  try {
    const user = await requireUser();
    const spaces = await myWorkspaces(user.id);
    const nameOf = new Map(spaces.map((w) => [w.id, w.name]));
    const scope = spaces.length ? or(isNull(tasks.workspaceId), inArray(tasks.workspaceId, spaces.map((w) => w.id))) : isNull(tasks.workspaceId);

    const rows = await db
      .select({
        id: tasks.id,
        title: tasks.title,
        dueAt: tasks.dueAt,
        meetingId: tasks.meetingId,
        meetingTitle: meetings.title,
        workspaceId: tasks.workspaceId,
      })
      .from(tasks)
      .leftJoin(meetings, eq(meetings.id, tasks.meetingId))
      .where(
        and(
          eq(tasks.assigneeId, user.id),
          eq(tasks.status, "open"),
          scope
        )
      )
      .orderBy(asc(tasks.dueAt), desc(tasks.createdAt))
      .limit(20);

    return {
      ok: true,
      data: rows.map((r) => ({
        id: r.id,
        title: r.title,
        dueAt: r.dueAt,
        meetingId: r.meetingId,
        meetingTitle: r.meetingTitle,
        workspaceName: r.workspaceId ? (nameOf.get(r.workspaceId) ?? "") : "Personal",
      })),
    };
  } catch (e) {
    console.error(e);
    return { ok: false, error: "internal_error" };
  }
}
