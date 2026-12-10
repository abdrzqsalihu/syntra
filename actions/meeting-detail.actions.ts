"use server";

import { currentUser } from "@clerk/nextjs/server";
import { eq } from "drizzle-orm";

import { upsertUserFromClerk } from "@/lib/clerk-sync";
import { db } from "@/lib/db";
import { guests, meetingParticipants, recordings, users } from "@/lib/db/schema";
import { MeetingAccessError, requireMeetingContext, type MeetingRole } from "@/lib/meeting-continuity-access";

async function requireUser() {
  const u = await currentUser();
  if (!u) throw new Error("You need to be signed in");
  await upsertUserFromClerk(db, u);
  return u;
}

export type MeetingDetail = {
  id: string;
  title: string;
  scheduledAt: Date | null;
  endedAt: Date | null;
  workspaceId: string | null;
  role: MeetingRole;
  participants: { name: string; role: string; joinedAt: Date }[];
  recordings: { id: string; url: string | null; status: string }[];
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
        guestName: guests.name,
        role: meetingParticipants.role,
        joinedAt: meetingParticipants.joinedAt,
      })
      .from(meetingParticipants)
      .leftJoin(users, eq(users.id, meetingParticipants.userId))
      .leftJoin(guests, eq(guests.id, meetingParticipants.guestId))
      .where(eq(meetingParticipants.meetingId, meetingId));

    const recordingRows = await db
      .select({ id: recordings.id, url: recordings.url, status: recordings.status })
      .from(recordings)
      .where(eq(recordings.meetingId, meetingId));

    return {
      ok: true,
      data: {
        id: meeting.id,
        title: meeting.title,
        scheduledAt: meeting.scheduledAt,
        endedAt: meeting.endedAt,
        workspaceId: meeting.workspaceId,
        role,
        participants: participantRows.map((p) => ({
          name: p.userName ?? p.guestName ?? "Unknown",
          role: p.role,
          joinedAt: p.joinedAt,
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
