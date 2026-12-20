"use server";

import { currentUser } from "@clerk/nextjs/server";
import { eq } from "drizzle-orm";

import { upsertUserFromClerk } from "@/lib/clerk-sync";
import { db } from "@/lib/db";
import { guests, meetingParticipants, recordings, users, workspaces } from "@/lib/db/schema";
import { MeetingAccessError, requireMeetingContext, type MeetingRole } from "@/lib/meeting-continuity-access";
import { streamClient } from "@/lib/meetingAccess";
import { ensureMeetingCode } from "@/lib/meeting-code";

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
  startedAt: Date | null;
  endedAt: Date | null;
  cancelledAt: Date | null;
  workspaceId: string | null;
  workspaceName: string | null;
  createdBy: string;
  /** Short public code for the meeting link. */
  code: string;
  role: MeetingRole;
  participants: { name: string; role: string; joinedAt: Date; leftAt: Date | null; image: string | null; isGuest: boolean }[];
  recordings: { id: string; url: string | null; status: string; durationS: number | null; createdAt: Date }[];
};

export async function getMeetingDetail(
  meetingId: string
): Promise<{ ok: true; data: MeetingDetail } | { ok: false; error: "not_found" | "internal_error" }> {
  try {
    const user = await requireUser();
    const { meeting, role } = await requireMeetingContext(db, meetingId, user.id);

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
      })
      .from(recordings)
      .where(eq(recordings.meetingId, meetingId));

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
        recordings: recordingRows,
      },
    };
  } catch (e) {
    if (e instanceof MeetingAccessError) return { ok: false, error: "not_found" };
    console.error(e);
    return { ok: false, error: "internal_error" };
  }
}

/**
 * On-demand recording reconciliation: asks Stream directly for this
 * meeting's recordings and upserts any the webhook missed. The Technical
 * Specification's nightly reconciliation job needs a scheduler this project
 * doesn't have yet (Infrastructure section, Risks) -- this button is the
 * pragmatic stand-in until one exists, same safety-net purpose.
 */
export async function reconcileRecordings(
  meetingId: string
): Promise<{ ok: true; data: { found: number } } | { ok: false; error: "not_found" | "internal_error" }> {
  try {
    const user = await requireUser();
    await requireMeetingContext(db, meetingId, user.id);

    const call = streamClient().video.call("default", meetingId);
    const result = await call.listRecordings();
    const streamRecordings = result.recordings ?? [];

    for (const rec of streamRecordings) {
      await db
        .insert(recordings)
        .values({
          meetingId,
          streamRecordingId: rec.session_id,
          url: rec.url,
          status: "ready",
          readyAt: new Date(),
        })
        .onConflictDoUpdate({
          target: recordings.streamRecordingId,
          set: { url: rec.url, status: "ready", readyAt: new Date() },
        });
    }

    return { ok: true, data: { found: streamRecordings.length } };
  } catch (e) {
    if (e instanceof MeetingAccessError) return { ok: false, error: "not_found" };
    console.error(e);
    return { ok: false, error: "internal_error" };
  }
}
