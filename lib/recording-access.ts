import "server-only";
import { and, asc, eq, isNull, sql } from "drizzle-orm";

import { db } from "@/lib/db";
import { recordingFiles, recordings } from "@/lib/db/schema";
import { requireMeetingContext } from "@/lib/meeting-continuity-access";
import { legacyFileMatches } from "@/lib/recordings";
import { streamCall } from "@/lib/stream-client";

/**
 * Recordings are never handed to the browser as a stored Stream URL. Pages
 * get a Syntra path (recordingPlaybackPath); opening it checks the viewer's
 * access to the meeting and only then asks Stream for a current URL, which
 * the route redirects to. A stored URL goes stale, and as a bearer link it
 * would have let anyone it was pasted to watch the recording.
 */
export function recordingPlaybackPath(recordingId: string): string {
  return `/api/recordings/${recordingId}/play`;
}

/** For list/detail payloads: the playback path when the recording is playable, else null. */
export function playbackUrlFor(row: { id: string; status: string; url: string | null }): string | null {
  return row.status === "ready" && row.url ? recordingPlaybackPath(row.id) : null;
}

/** How many files a recording is in, for list and detail queries. Rows from before files were tracked have one. */
export const partCount = sql<number>`GREATEST(1, (SELECT count(*) FROM ${recordingFiles} WHERE ${recordingFiles.recordingId} = ${recordings.id} AND ${recordingFiles.deletedAt} IS NULL))::int`;

/**
 * A fresh, Stream-signed URL for one recording (one part of it, when Stream
 * split a long take into several files), or null if the viewer may not
 * see it or it no longer exists. Throws only on unexpected failures.
 */
export async function freshRecordingUrl(viewerId: string, recordingId: string, part = 1): Promise<string | null> {
  const [rec] = await db.select().from(recordings).where(eq(recordings.id, recordingId));
  if (!rec || rec.status !== "ready" || rec.deletedAt) return null;

  // Same boundary as the meeting's record page.
  const allowed = await requireMeetingContext(db, rec.meetingId, viewerId).then(
    () => true,
    () => false
  );
  if (!allowed) return null;

  const files = await db
    .select()
    .from(recordingFiles)
    .where(and(eq(recordingFiles.recordingId, rec.id), isNull(recordingFiles.deletedAt)))
    .orderBy(asc(recordingFiles.startedAt), asc(recordingFiles.createdAt));
  const wanted = files[part - 1];
  if (files.length && !wanted) return null;

  const { recordings: live = [] } = await streamCall(rec.meetingId).listRecordings();
  if (wanted) return live.find((r) => r.session_id === wanted.sessionId && r.filename === wanted.filename)?.url ?? null;
  // From before files were tracked: several takes can share a session, and the stored URL names this one's file.
  const inSession = live.filter((r) => r.session_id === rec.streamRecordingId);
  return (inSession.find((r) => legacyFileMatches(rec, r)) ?? (inSession.length === 1 ? inSession[0] : undefined))?.url ?? null;
}
