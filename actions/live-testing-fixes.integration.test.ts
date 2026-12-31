import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { db } from "@/lib/db";
import { meetings, notes, notifications, tasks, users, workspaceMembers, workspaces } from "@/lib/db/schema";

/**
 * Regression coverage for the live-testing bug-fix phase: the Recent
 * Activity "1970" date (an instant meeting falling back to new Date(0)),
 * and note/task deletion being both unimplemented and, now that it exists,
 * actually server-enforced rather than just UI-gated.
 */

type FakeClerkUser = {
  id: string;
  username: string;
  emailAddresses: { emailAddress: string }[];
};

let activeUser: FakeClerkUser;

vi.mock("@clerk/nextjs/server", () => ({
  currentUser: () => Promise.resolve(activeUser),
  clerkClient: () => Promise.resolve({ organizations: {}, users: { getUser: () => Promise.resolve(activeUser) } }),
}));

const { getWorkspaceActivity } = await import("./workspace.actions");
const { createNote, deleteNote, listMeetingNotes } = await import("./notes.actions");
const { createTask, deleteTask, listMeetingTasks } = await import("./tasks.actions");

const run = `live-fixes-${Date.now()}`;
const ownerId = `${run}-owner`;
const memberId = `${run}-member`;
const outsiderId = `${run}-outsider`;
const workspaceId = `${run}-ws`;
const meetingId = `${run}-meeting`;

const owner: FakeClerkUser = { id: ownerId, username: "owner", emailAddresses: [{ emailAddress: `${ownerId}@example.test` }] };
const member: FakeClerkUser = { id: memberId, username: "member", emailAddresses: [{ emailAddress: `${memberId}@example.test` }] };
const outsider: FakeClerkUser = { id: outsiderId, username: "outsider", emailAddresses: [{ emailAddress: `${outsiderId}@example.test` }] };

const asOwner = () => {
  activeUser = owner;
};
const asMember = () => {
  activeUser = member;
};
const asOutsider = () => {
  activeUser = outsider;
};

beforeAll(async () => {
  await db.insert(users).values([
    { id: ownerId, name: "Owner", email: owner.emailAddresses[0].emailAddress },
    { id: memberId, name: "Member", email: member.emailAddresses[0].emailAddress },
  ]);
  await db.insert(workspaces).values({ id: workspaceId, name: "Live Fixes Test Workspace", createdBy: ownerId });
  await db.insert(workspaceMembers).values([
    { workspaceId, userId: ownerId, role: "owner" },
    { workspaceId, userId: memberId, role: "member" },
  ]);
  await db.insert(meetings).values({ id: meetingId, workspaceId, title: "Live fixes test meeting", createdBy: ownerId });
}, 30000);

afterAll(async () => {
  await db.delete(notifications).where(eq(notifications.userId, ownerId));
  await db.delete(notifications).where(eq(notifications.userId, memberId));
  await db.delete(notes).where(eq(notes.workspaceId, workspaceId));
  await db.delete(tasks).where(eq(tasks.workspaceId, workspaceId));
  await db.delete(meetings).where(eq(meetings.id, meetingId));
  await db.delete(workspaceMembers).where(eq(workspaceMembers.workspaceId, workspaceId));
  await db.delete(workspaces).where(eq(workspaces.id, workspaceId));
  await db.delete(users).where(eq(users.id, ownerId));
  await db.delete(users).where(eq(users.id, memberId));
  await db.delete(users).where(eq(users.id, outsiderId));
}, 30000);

describe("Recent Activity never shows the 1970 epoch fallback", () => {
  it("an instant meeting (no scheduledAt, no endedAt) shows its real createdAt, not new Date(0)", async () => {
    const instantId = `${run}-instant`;
    await db.insert(meetings).values({ id: instantId, workspaceId, title: "Instant", createdBy: ownerId });

    asOwner();
    const res = await getWorkspaceActivity(workspaceId);
    expect(res.ok).toBe(true);
    if (!res.ok) return;

    const entry = res.data.find((a) => a.kind === "meeting" && a.id === instantId);
    expect(entry).toBeDefined();
    // 1970-01-01 is what `new Date(0)` would produce -- the actual bug.
    expect(entry!.at.getFullYear()).toBeGreaterThan(2000);
    expect(Date.now() - entry!.at.getTime()).toBeLessThan(60000);

    await db.delete(meetings).where(eq(meetings.id, instantId));
  });
});

describe("note and task deletion is enforced server-side, not just hidden in the UI", () => {
  let noteId: string;
  let taskId: string;

  it("the author can delete their own note", async () => {
    asMember();
    const created = await createNote({ meetingId, body: "a note to delete", type: "note" });
    expect(created.ok).toBe(true);
    if (created.ok) noteId = created.data.id;

    const del = await deleteNote(noteId);
    expect(del.ok).toBe(true);

    const list = await listMeetingNotes(meetingId);
    expect(list.ok).toBe(true);
    if (list.ok) expect(list.data.some((n) => n.id === noteId)).toBe(false);
  });

  it("a non-author, non-manager cannot delete someone else's note -- even by calling the action directly", async () => {
    asOwner();
    const created = await createNote({ meetingId, body: "owner's note", type: "note" });
    expect(created.ok).toBe(true);
    if (!created.ok) return;
    const theNoteId = created.data.id;

    asMember(); // a plain member, not the author, not a manager
    const del = await deleteNote(theNoteId);
    expect(del).toMatchObject({ ok: false, error: "not_found" });

    const list = await listMeetingNotes(meetingId);
    expect(list.ok).toBe(true);
    if (list.ok) expect(list.data.some((n) => n.id === theNoteId)).toBe(true); // still there

    await db.delete(notes).where(eq(notes.id, theNoteId));
  });

  it("a workspace owner can delete another member's note", async () => {
    asMember();
    const created = await createNote({ meetingId, body: "member's note", type: "note" });
    expect(created.ok).toBe(true);
    if (!created.ok) return;

    asOwner();
    const del = await deleteNote(created.data.id);
    expect(del.ok).toBe(true);
  });

  it("the task author can delete their own task", async () => {
    asMember();
    const created = await createTask({ meetingId, title: "a task to delete" });
    expect(created.ok).toBe(true);
    if (created.ok) taskId = created.data.id;

    const del = await deleteTask(taskId);
    expect(del.ok).toBe(true);

    const list = await listMeetingTasks(meetingId);
    expect(list.ok).toBe(true);
    if (list.ok) expect(list.data.some((t) => t.id === taskId)).toBe(false);
  });

  it("an outsider with no membership in this meeting's workspace cannot delete a task", async () => {
    asMember();
    const created = await createTask({ meetingId, title: "owner-manageable task" });
    expect(created.ok).toBe(true);
    if (!created.ok) return;

    asOutsider();
    const del = await deleteTask(created.data.id);
    expect(del).toMatchObject({ ok: false, error: "not_found" });

    asOwner();
    await deleteTask(created.data.id); // cleanup, as the legitimate owner
  });
});
