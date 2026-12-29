import "server-only";
import { eq } from "drizzle-orm";

import { db } from "@/lib/db";
import { recordings } from "@/lib/db/schema";
import { requireMeetingContext } from "@/lib/meeting-continuity-access";
import { streamClient } from "@/lib/meetingAccess";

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

/**
 * A fresh, Stream-signed URL for one recording, or null if the viewer may not
 * see it or it no longer exists. Throws only on unexpected failures.
 */
export async function freshRecordingUrl(viewerId: string, recordingId: string): Promise<string | null> {
  const [rec] = await db.select().from(recordings).where(eq(recordings.id, recordingId));
  if (!rec || rec.status !== "ready") return null;

  // Same boundary as the meeting's record page.
  const allowed = await requireMeetingContext(db, rec.meetingId, viewerId).then(
    () => true,
    () => false
  );
  if (!allowed) return null;

  const { recordings: live = [] } = await streamClient().video.call("default", rec.meetingId).listRecordings();
  const matches = live.filter((r) => r.session_id === rec.streamRecordingId);
  if (matches.length === 0) return null;
  // Several takes can share a session; the stored URL names the file this row was made from.
  const exact = rec.url ? matches.find((r) => r.filename && rec.url!.includes(r.filename)) : undefined;
  return (exact ?? matches[0]).url ?? null;
}
