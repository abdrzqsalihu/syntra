"use server";

import { currentUser } from "@clerk/nextjs/server";
import { and, eq, sql } from "drizzle-orm";
import { z } from "zod";

import { upsertUserFromClerk } from "@/lib/clerk-sync";
import { db } from "@/lib/db";
import { meetings, notes, tasks } from "@/lib/db/schema";
import { memberCanReadNotes } from "@/lib/notes-access";
import { getWorkspaceMembership } from "@/lib/workspace-access";

/**
 * Postgres full-text search (ADR-9) -- `to_tsvector`/`plainto_tsquery`
 * computed at query time, no dedicated search service and no schema change.
 * Scoped by workspace membership like every other read -- search is not a
 * separate privilege boundary (Technical Specification §Recording/continuity).
 */

async function requireUser() {
  const u = await currentUser();
  if (!u) throw new Error("You need to be signed in");
  await upsertUserFromClerk(db, u);
  return u;
}

export type SearchResult = {
  kind: "meeting" | "note" | "decision" | "task";
  id: string;
  meetingId: string | null;
  meetingTitle: string | null; // the containing meeting, for a note/decision/task result's context line
  title: string;
  status?: "open" | "done"; // tasks only
};

export async function searchWorkspace(
  workspaceId: string,
  query: string
): Promise<{ ok: true; data: SearchResult[] } | { ok: false; error: "not_found" | "invalid_input" }> {
  const parsed = z.string().trim().min(1).max(200).safeParse(query);
  if (!parsed.success) return { ok: false, error: "invalid_input" };

  const user = await requireUser();
  const membership = await getWorkspaceMembership(db, workspaceId, user.id);
  if (!membership) return { ok: false, error: "not_found" };

  const q = parsed.data;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const matches = (col: any) => sql`to_tsvector('english', ${col}) @@ plainto_tsquery('english', ${q})`;

  const [meetingRows, noteRows, taskRows] = await Promise.all([
    db
      .select({ id: meetings.id, title: meetings.title })
      .from(meetings)
      .where(and(eq(meetings.workspaceId, workspaceId), matches(meetings.title)))
      .limit(10),
    db
      .select({
        id: notes.id,
        meetingId: notes.meetingId,
        meetingTitle: meetings.title,
        type: notes.type,
        body: notes.body,
        createdBy: meetings.createdBy,
        notesVisibility: meetings.notesVisibility,
        notesAccess: meetings.notesAccess,
      })
      .from(notes)
      .innerJoin(meetings, eq(meetings.id, notes.meetingId))
      .where(and(eq(notes.workspaceId, workspaceId), eq(notes.status, "published"), matches(notes.body)))
      .limit(10),
    db
      .select({ id: tasks.id, meetingId: tasks.meetingId, meetingTitle: meetings.title, title: tasks.title, status: tasks.status })
      .from(tasks)
      .innerJoin(meetings, eq(meetings.id, tasks.meetingId))
      .where(and(eq(tasks.workspaceId, workspaceId), matches(tasks.title)))
      .limit(10),
  ]);

  const results: SearchResult[] = [
    ...meetingRows.map((m) => ({ kind: "meeting" as const, id: m.id, meetingId: m.id, meetingTitle: null, title: m.title })),
    // Respect each meeting's notes visibility -- search must not be a side door.
    ...noteRows.filter((n) => memberCanReadNotes(n, user.id)).map((n) => ({
      kind: (n.type === "decision" ? "decision" : "note") as "decision" | "note",
      id: n.id,
      meetingId: n.meetingId,
      meetingTitle: n.meetingTitle,
      title: n.body.length > 100 ? `${n.body.slice(0, 100)}…` : n.body,
    })),
    ...taskRows.map((t) => ({
      kind: "task" as const,
      id: t.id,
      meetingId: t.meetingId,
      meetingTitle: t.meetingTitle,
      title: t.title,
      status: t.status,
    })),
  ];

  return { ok: true, data: results };
}
