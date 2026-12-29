import "server-only";
import { and, eq, inArray, isNull } from "drizzle-orm";

import { db } from "@/lib/db";
import { recordings } from "@/lib/db/schema";
import { streamClient } from "@/lib/meetingAccess";

/**
 * Deletes recording files at Stream and marks their rows deleted. Used by
 * retention, account deletion and workspace purge. A file Stream already
 * removed (its own two-week expiry, or a previous attempt) counts as done.
 */
export async function deleteRecordingFiles(meetingId: string, recordingIds?: string[]): Promise<number> {
  const rows = await db
    .select()
    .from(recordings)
    .where(and(eq(recordings.meetingId, meetingId), isNull(recordings.deletedAt), recordingIds ? inArray(recordings.id, recordingIds) : undefined));
  if (rows.length === 0) return 0;

  const call = streamClient().video.call("default", meetingId);
  let live: { session_id: string; filename: string; url: string }[] = [];
  try {
    live = (await call.listRecordings()).recordings ?? [];
  } catch (e) {
    // The call itself may be gone; nothing left at Stream to delete.
    console.warn("listRecordings failed during deletion", meetingId, e);
  }

  let deleted = 0;
  for (const row of rows) {
    const files = live.filter((r) => r.session_id === row.streamRecordingId && (!row.url || row.url.includes(r.filename) || live.filter((x) => x.session_id === row.streamRecordingId).length === 1));
    for (const f of files) {
      await call.deleteRecording({ session: f.session_id, filename: f.filename });
    }
    await db.update(recordings).set({ deletedAt: new Date(), url: null }).where(eq(recordings.id, row.id));
    deleted++;
  }
  return deleted;
}
