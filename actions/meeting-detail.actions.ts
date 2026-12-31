"use server";

import { currentUser } from "@clerk/nextjs/server";
import { and, asc, eq, isNull, sql } from "drizzle-orm";

import { upsertUserFromClerk } from "@/lib/clerk-sync";
import { db } from "@/lib/db";
import { guests, meetingParticipants, recordings, users, workspaces } from "@/lib/db/schema";
import { MeetingAccessError, requireMeetingContext, requireMeetingReadContext, type MeetingReadRole } from "@/lib/meeting-continuity-access";
import { ensureMeetingCode } from "@/lib/meeting-code";
import { partCount, playbackUrlFor } from "@/lib/recording-access";
import { recoverFiles } from "@/lib/recordings";

async function requireUser() {
  const u = await currentUser();
  if (!u) throw new Error("You need to be signed in");
  await upsertUserFromClerk(db, u);
  return u;
}

export type MeetingDetail = {
  id: string;
  title: string;
  createdAt: Date;
  scheduledAt: Date | null;
  /** Planned length, for scheduled meetings. */
  durationMinutes: number;
  startedAt: Date | null;
  endedAt: Date | null;
  cancelledAt: Date | null;
  workspaceId: string | null;
  workspaceName: string | null;
  createdBy: string;
  /** Short public code for the meeting link. */
  code: string;
  role: MeetingReadRole;
  participants: { name: string; role: string; joinedAt: Date; leftAt: Date | null; image: string | null; isGuest: boolean }[];
  recordings: { id: string; url: string | null; status: string; durationS: number | null; createdAt: Date; parts: number }[];
};

export async function getMeetingDetail(
  meetingId: string
): Promise<{ ok: true; data: MeetingDetail } | { ok: false; error: "not_found" | "internal_error" }> {
  try {
    const user = await requireUser();
    const { meeting, role } = await requireMeetingReadContext(db, meetingId, user.id);

    const participantRows = await db
      .select({
        userName: users.name,
        userImage: users.imageUrl,
        guestName: guests.name,
        role: meetingParticipants.role,
        joinedAt: meetingParticipants.joinedAt,
        leftAt: meetingParticipants.leftAt,
      })
      .from(meetingParticipants)
      .leftJoin(users, eq(users.id, meetingParticipants.userId))
      .leftJoin(guests, eq(guests.id, meetingParticipants.guestId))
      .where(eq(meetingParticipants.meetingId, meetingId));

    const recordingRows = await db
      .select({
        id: recordings.id,
        url: recordings.url,
        status: recordings.status,
        durationS: recordings.durationS,
        createdAt: recordings.createdAt,
        parts: partCount,
      })
      .from(recordings)
      // Attendees without workspace access don't get recordings; deleted (retention) ones are gone for everyone.
      .where(and(eq(recordings.meetingId, meetingId), isNull(recordings.deletedAt), role === "attendee" ? sql`false` : undefined))
      .orderBy(asc(recordings.createdAt));

    const [workspace] = meeting.workspaceId
      ? await db.select({ name: workspaces.name }).from(workspaces).where(eq(workspaces.id, meeting.workspaceId))
      : [];

    return {
      ok: true,
      data: {
        id: meeting.id,
        title: meeting.title,
        createdAt: meeting.createdAt,
        scheduledAt: meeting.scheduledAt,
        durationMinutes: meeting.durationMinutes,
        startedAt: meeting.startedAt,
        endedAt: meeting.endedAt,
        cancelledAt: meeting.cancelledAt,
        workspaceId: meeting.workspaceId,
        workspaceName: workspace?.name ?? null,
        createdBy: meeting.createdBy,
        code: meeting.code ?? (await ensureMeetingCode(meeting.id)) ?? meeting.id,
        role,
        participants: participantRows.map((p) => ({
          name: p.userName ?? p.guestName ?? "Unknown",
          role: p.role,
          joinedAt: p.joinedAt,
          leftAt: p.leftAt,
          image: p.userImage ?? null,
          isGuest: !p.userName && !!p.guestName,
        })),
        // Playback goes through /api/recordings/<id>/play, never the stored Stream link.
        recordings: recordingRows.map((r) => ({ ...r, url: playbackUrlFor(r) })),
      },
    };
  } catch (e) {
    if (e instanceof MeetingAccessError) return { ok: false, error: "not_found" };
    console.error(e);
    return { ok: false, error: "internal_error" };
  }
}

/**
 * On-demand recovery: asks Stream for this meeting's files and puts any the
 * webhook missed under their take. The scheduled job does the same for takes
 * it knows are unfinished (lib/recordings.ts); this also finds older ones.
 */
export async function reconcileRecordings(
  meetingId: string
): Promise<{ ok: true; data: { found: number } } | { ok: false; error: "not_found" | "internal_error" }> {
  try {
    const user = await requireUser();
    const { meeting } = await requireMeetingContext(db, meetingId, user.id);
    const { found } = await recoverFiles(meeting);
    return { ok: true, data: { found } };
  } catch (e) {
    if (e instanceof MeetingAccessError) return { ok: false, error: "not_found" };
    console.error(e);
    return { ok: false, error: "internal_error" };
  }
}
