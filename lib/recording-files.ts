import "server-only";
import { and, eq, inArray, isNull } from "drizzle-orm";

import { db } from "@/lib/db";
import { recordingFiles, recordings, type Recording } from "@/lib/db/schema";
import { legacyFileMatches, type StreamFile } from "@/lib/recordings";
import { streamCall, streamStatus } from "@/lib/stream-client";

const DAY = 24 * 60 * 60 * 1000;
/** Stream deletes recordings itself after two weeks, so well past that a file it won't talk about is gone. */
const CERTAINLY_GONE_MS = 21 * DAY;

/**
 * Deletes recordings at Stream, every file of each take, and marks them
 * deleted. Used by retention, account deletion and workspace purge. A file
 * Stream already removed counts as done. Each file is marked as it goes, so a
 * failure part-way leaves only the rest for the next attempt; a take is
 * marked deleted once none of its files are left. Throws if any take
 * couldn't be finished, after trying them all.
 */
export async function deleteRecordingFiles(meetingId: string, recordingIds?: string[]): Promise<number> {
  const rows = await db
    .select()
    .from(recordings)
    .where(and(eq(recordings.meetingId, meetingId), isNull(recordings.deletedAt), recordingIds ? inArray(recordings.id, recordingIds) : undefined));
  if (rows.length === 0) return 0;

  let listed: StreamFile[] | null = null;
  const list = async () => {
    if (listed) return listed;
    try {
      listed = (await streamCall(meetingId).listRecordings()).recordings ?? [];
    } catch (e) {
      if (streamStatus(e) !== 404) throw e;
      listed = []; // the call itself is gone, and its files with it
    }
    return listed;
  };

  let deleted = 0;
  let failure: unknown;
  for (const take of rows) {
    try {
      const files = await db.select().from(recordingFiles).where(eq(recordingFiles.recordingId, take.id));
      if (files.length) {
        for (const f of files.filter((x) => !x.deletedAt)) {
          await deleteFile(meetingId, take, { session_id: f.sessionId, filename: f.filename }, list);
          await db.update(recordingFiles).set({ deletedAt: new Date() }).where(eq(recordingFiles.id, f.id));
        }
      } else if (take.streamRecordingId) {
        // Made before takes listed their files: the stored URL names the one it has.
        for (const f of (await list()).filter((x) => legacyFileMatches(take, x))) await deleteFile(meetingId, take, f, list);
      }
      await db.update(recordings).set({ deletedAt: new Date(), url: null }).where(eq(recordings.id, take.id));
      deleted++;
    } catch (e) {
      failure = e;
      await db.update(recordings).set({ deleteAttemptedAt: new Date() }).where(eq(recordings.id, take.id));
    }
  }
  if (failure) throw failure;
  return deleted;
}

async function deleteFile(meetingId: string, take: Recording, file: StreamFile, list: () => Promise<StreamFile[]>): Promise<void> {
  try {
    await streamCall(meetingId).deleteRecording({ session: file.session_id, filename: file.filename });
  } catch (e) {
    if (streamStatus(e) === 404) return;
    if (await isMissing(file, list)) return;
    if (Date.now() - (take.endedAt ?? take.createdAt).getTime() > CERTAINLY_GONE_MS) return;
    throw e;
  }
}

/** Stream goes on listing files after they expire, so being listed proves nothing; its link answering 404 does. */
async function isMissing(file: StreamFile, list: () => Promise<StreamFile[]>): Promise<boolean> {
  try {
    const listed = (await list()).find((f) => f.session_id === file.session_id && f.filename === file.filename);
    if (!listed) return true;
    if (!listed.url) return false;
    const res = await fetch(listed.url, { headers: { Range: "bytes=0-0" }, signal: AbortSignal.timeout(5000) });
    await res.body?.cancel();
    return res.status === 404 || res.status === 410;
  } catch {
    return false;
  }
}
