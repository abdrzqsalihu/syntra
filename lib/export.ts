import "server-only";
import { and, asc, eq, inArray, isNull } from "drizzle-orm";
import { strToU8, zipSync } from "fflate";

import { db } from "@/lib/db";
import { guests, meetingInvitees, meetingParticipants, meetings, messages, notes, recordings, tasks, users, workspaceMembers, workspaces } from "@/lib/db/schema";
import { memberCanReadNotes } from "@/lib/notes-access";

/**
 * Data export as a ZIP: human-readable CSVs plus JSON for re-import, and a
 * README describing them. What goes in follows the same rules as the app:
 * notes the exporter couldn't read in Syntra (visibility "host"/"selected")
 * are left out, and recordings are listed without links (playback stays
 * behind Syntra's access check; files expire at Stream).
 */

const MAX_ROWS = 20_000;

function csv(rows: Record<string, unknown>[], columns: string[]): string {
  const cell = (v: unknown) => {
    if (v === null || v === undefined) return "";
    const s = v instanceof Date ? v.toISOString() : String(v);
    // Leading =,+,-,@ would be evaluated by spreadsheet apps (CSV injection).
    const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
    return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
  };
  return [columns.join(","), ...rows.map((r) => columns.map((c) => cell(r[c])).join(","))].join("\r\n") + "\r\n";
}

function json(v: unknown) {
  return JSON.stringify(v, null, 2) + "\n";
}

type Files = Record<string, Uint8Array>;
const put = (files: Files, name: string, text: string) => (files[name] = strToU8(text));

async function meetingBundle(files: Files, meetingRows: (typeof meetings.$inferSelect)[], viewerId: string) {
  const ids = meetingRows.map((m) => m.id);
  const safeIds = ids.length ? ids : ["__none__"];
  const readable = new Set(meetingRows.filter((m) => memberCanReadNotes(m, viewerId)).map((m) => m.id));
  const titleOf = new Map(meetingRows.map((m) => [m.id, m.title]));

  const meetingOut = meetingRows.map((m) => ({
    id: m.id,
    title: m.title,
    scheduledAt: m.scheduledAt,
    durationMinutes: m.durationMinutes,
    startedAt: m.startedAt,
    endedAt: m.endedAt,
    cancelledAt: m.cancelledAt,
    createdAt: m.createdAt,
    createdBy: m.createdBy,
    notesVisibility: m.notesVisibility,
  }));
  put(files, "meetings.csv", csv(meetingOut, Object.keys(meetingOut[0] ?? { id: 1, title: 1 })));

  const noteRows = (
    await db
      .select({ id: notes.id, meetingId: notes.meetingId, type: notes.type, status: notes.status, body: notes.body, author: users.name, createdAt: notes.createdAt })
      .from(notes)
      .leftJoin(users, eq(users.id, notes.authorId))
      .where(inArray(notes.meetingId, safeIds))
      .orderBy(asc(notes.createdAt))
      .limit(MAX_ROWS)
  ).filter((n) => readable.has(n.meetingId));
  const notesOut = noteRows.map((n) => ({ ...n, meeting: titleOf.get(n.meetingId) ?? "" }));
  put(files, "notes.csv", csv(notesOut, ["id", "meetingId", "meeting", "type", "status", "author", "createdAt", "body"]));

  const taskRows = await db
    .select({ id: tasks.id, meetingId: tasks.meetingId, title: tasks.title, status: tasks.status, assignee: users.name, dueAt: tasks.dueAt, createdAt: tasks.createdAt, completedAt: tasks.completedAt })
    .from(tasks)
    .leftJoin(users, eq(users.id, tasks.assigneeId))
    .where(inArray(tasks.meetingId, safeIds))
    .orderBy(asc(tasks.createdAt))
    .limit(MAX_ROWS);
  const tasksOut = taskRows.map((t) => ({ ...t, meeting: t.meetingId ? (titleOf.get(t.meetingId) ?? "") : "" }));
  put(files, "tasks.csv", csv(tasksOut, ["id", "meetingId", "meeting", "title", "status", "assignee", "dueAt", "createdAt", "completedAt"]));

  const chatRows = await db
    .select({ id: messages.id, meetingId: messages.meetingId, author: messages.authorName, body: messages.body, createdAt: messages.createdAt })
    .from(messages)
    .where(inArray(messages.meetingId, safeIds))
    .orderBy(asc(messages.createdAt))
    .limit(MAX_ROWS);
  const chatOut = chatRows.map((c) => ({ ...c, meeting: titleOf.get(c.meetingId) ?? "" }));
  put(files, "chat.csv", csv(chatOut, ["id", "meetingId", "meeting", "author", "createdAt", "body"]));

  const attendance = await db
    .select({ meetingId: meetingParticipants.meetingId, user: users.name, guest: guests.name, role: meetingParticipants.role, joinedAt: meetingParticipants.joinedAt, leftAt: meetingParticipants.leftAt })
    .from(meetingParticipants)
    .leftJoin(users, eq(users.id, meetingParticipants.userId))
    .leftJoin(guests, eq(guests.id, meetingParticipants.guestId))
    .where(inArray(meetingParticipants.meetingId, safeIds))
    .limit(MAX_ROWS);
  const attendanceOut = attendance.map((a) => ({ meetingId: a.meetingId, meeting: titleOf.get(a.meetingId) ?? "", name: a.user ?? a.guest ?? "", guest: !a.user, role: a.role, joinedAt: a.joinedAt, leftAt: a.leftAt }));
  put(files, "attendance.csv", csv(attendanceOut, ["meetingId", "meeting", "name", "guest", "role", "joinedAt", "leftAt"]));

  const invitees = await db
    .select({ meetingId: meetingInvitees.meetingId, email: meetingInvitees.email, name: meetingInvitees.name, removedAt: meetingInvitees.removedAt })
    .from(meetingInvitees)
    .where(inArray(meetingInvitees.meetingId, safeIds))
    .limit(MAX_ROWS);
  put(files, "invitees.csv", csv(invitees, ["meetingId", "email", "name", "removedAt"]));

  const recs = await db
    .select({ id: recordings.id, meetingId: recordings.meetingId, status: recordings.status, durationS: recordings.durationS, createdAt: recordings.createdAt })
    .from(recordings)
    .where(and(inArray(recordings.meetingId, safeIds), isNull(recordings.deletedAt)))
    .limit(MAX_ROWS);
  put(files, "recordings.csv", csv(recs.map((r) => ({ ...r, meeting: titleOf.get(r.meetingId) ?? "" })), ["id", "meetingId", "meeting", "status", "durationS", "createdAt"]));

  put(files, "data.json", json({ meetings: meetingOut, notes: notesOut, tasks: tasksOut, chat: chatOut, attendance: attendanceOut, invitees, recordings: recs }));
  return { meetings: meetingRows.length, notesOmitted: meetingRows.length - readable.size };
}

function readme(kind: "workspace" | "personal", name: string, notesOmitted: number) {
  return [
    `Syntra ${kind} export: ${name}`,
    `Exported ${new Date().toISOString()}`,
    "",
    "Files",
    kind === "workspace" ? "  workspace.json   the workspace and its members" : "  account.json     your profile",
    "  meetings.csv     every meeting (times in UTC, ISO 8601)",
    "  notes.csv        notes and decisions you were allowed to read",
    "  tasks.csv        tasks and their status",
    "  chat.csv         meeting chat messages",
    "  attendance.csv   who joined each meeting, and when",
    "  invitees.csv     people invited by email",
    "  recordings.csv   recordings that exist (watch them in Syntra; links aren't included)",
    "  data.json        all of the above in one JSON document",
    "",
    notesOmitted > 0 ? `Notes from ${notesOmitted} meeting(s) were left out because their host limited who can read them.` : "",
  ].join("\n");
}

export async function buildWorkspaceExport(workspaceId: string, viewerId: string): Promise<{ filename: string; zip: Uint8Array }> {
  const [ws] = await db.select().from(workspaces).where(eq(workspaces.id, workspaceId));
  if (!ws) throw new Error("Workspace not found");
  const files: Files = {};
  const members = await db
    .select({ name: users.name, email: users.email, role: workspaceMembers.role, joinedAt: workspaceMembers.joinedAt })
    .from(workspaceMembers)
    .innerJoin(users, eq(users.id, workspaceMembers.userId))
    .where(eq(workspaceMembers.workspaceId, workspaceId));
  put(files, "workspace.json", json({ id: ws.id, name: ws.name, createdAt: ws.createdAt, members }));
  put(files, "members.csv", csv(members, ["name", "email", "role", "joinedAt"]));
  const ms = await db.select().from(meetings).where(and(eq(meetings.workspaceId, workspaceId), eq(meetings.isPersonalRoom, false))).orderBy(asc(meetings.createdAt)).limit(MAX_ROWS);
  const { notesOmitted } = await meetingBundle(files, ms, viewerId);
  put(files, "README.txt", readme("workspace", ws.name, notesOmitted));
  const slug = ws.name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "workspace";
  return { filename: `syntra-${slug}-${new Date().toISOString().slice(0, 10)}.zip`, zip: zipSync(files, { level: 6 }) };
}

export async function buildPersonalExport(userId: string): Promise<{ filename: string; zip: Uint8Array }> {
  const [u] = await db.select().from(users).where(eq(users.id, userId));
  if (!u) throw new Error("User not found");
  const files: Files = {};
  put(files, "account.json", json({ id: u.id, name: u.name, email: u.email, createdAt: u.createdAt }));
  const ms = await db.select().from(meetings).where(and(isNull(meetings.workspaceId), eq(meetings.createdBy, userId))).orderBy(asc(meetings.createdAt)).limit(MAX_ROWS);
  const { notesOmitted } = await meetingBundle(files, ms, userId);
  put(files, "README.txt", readme("personal", u.name, notesOmitted));
  return { filename: `syntra-personal-${new Date().toISOString().slice(0, 10)}.zip`, zip: zipSync(files, { level: 6 }) };
}
