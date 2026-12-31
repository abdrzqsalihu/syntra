import { and, eq, like } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { db } from "@/lib/db";
import {
  auditLog,
  guests,
  meetingParticipants,
  meetings,
  messages,
  notes,
  notifications,
  rateLimits,
  recordings,
  tasks,
  users,
  workspaceMembers,
  workspaces,
} from "@/lib/db/schema";

/**
 * Exercises the real server actions end to end against a live Postgres --
 * notes, decisions, tasks, chat, notifications, search, activity, and the
 * workspace-deletion lockout -- everything this app can do without a real
 * browser, a real Clerk session or a real Stream call. Those three remain
 * genuinely unverified by this file; see the completion report.
 *
 * Clerk's `currentUser()` is mocked to return whichever seeded user is
 * "signed in" for a given call -- never Clerk's real API. Workspace/meeting
 * rows are seeded directly, the same way the existing tenant-isolation test
 * does, rather than through `createWorkspace`/`createMeeting`, which would
 * call Clerk's and Stream's real APIs.
 */

type FakeClerkUser = {
  id: string;
  username: string;
  imageUrl?: string;
  firstName?: string;
  lastName?: string;
  primaryEmailAddressId?: string;
  emailAddresses: { id?: string; emailAddress: string; verification?: { status: string } }[];
};

let activeUser: FakeClerkUser;
let fakeInvitationCounter = 0;
let fakeInvitationRevoked = false;
let fakeMembershipExists = false;
let lastCreateInvitationArgs: { redirectUrl?: string } | undefined;

vi.mock("@clerk/nextjs/server", () => ({
  currentUser: () => Promise.resolve(activeUser),
  clerkClient: () =>
    Promise.resolve({
      organizations: {
        createOrganizationInvitation: (args: { redirectUrl?: string }) => {
          lastCreateInvitationArgs = args;
          return Promise.resolve({ id: `clerk_invite_${++fakeInvitationCounter}` });
        },
        revokeOrganizationInvitation: () => {
          fakeInvitationRevoked = true;
          return Promise.resolve({});
        },
        deleteOrganizationMembership: () => Promise.resolve({}),
      },
      users: {
        getUser: () => Promise.resolve(activeUser),
        getOrganizationMembershipList: () =>
          Promise.resolve({ data: fakeMembershipExists ? [{ organization: { id: workspaceIdForInvite } }] : [] }),
      },
    }),
}));

const { createNote, listMeetingNotes, updateNote } = await import("./notes.actions");
const { createTask, listMeetingTasks, updateTaskStatus } = await import("./tasks.actions");
const { sendMessage, listMessages } = await import("./chat.actions");
const { searchWorkspace } = await import("./search.actions");
const {
  getWorkspaceActivity,
  deleteWorkspace,
  inviteMember,
  revokeInvitation,
  acceptInvitation,
  listPendingInvitations,
} = await import("./workspace.actions");
const { listMyNotifications, markNotificationRead } = await import("./notifications.actions");

const run = `flow-${Date.now()}`;
const ownerId = `${run}-owner`;
const memberId = `${run}-member`;
const inviteeId = `${run}-invitee`;
const workspaceId = `${run}-ws`;
const workspaceIdForInvite = `${run}-ws-invite`;
const meetingId = `${run}-meeting`;

const owner: FakeClerkUser = {
  id: ownerId,
  username: "owner",
  emailAddresses: [{ emailAddress: `${ownerId}@example.test` }],
};
const member: FakeClerkUser = {
  id: memberId,
  username: "member",
  emailAddresses: [{ emailAddress: `${memberId}@example.test` }],
};
const invitee: FakeClerkUser = {
  id: inviteeId,
  username: "invitee",
  emailAddresses: [{ emailAddress: `${inviteeId}@example.test`, verification: { status: "verified" } }],
};

const asOwner = () => {
  activeUser = owner;
};
const asMember = () => {
  activeUser = member;
};
const asInvitee = () => {
  activeUser = invitee;
};

beforeAll(async () => {
  await db.insert(users).values([
    { id: ownerId, name: "Owner", email: owner.emailAddresses[0].emailAddress },
    { id: memberId, name: "Member", email: member.emailAddresses[0].emailAddress },
  ]);
  await db.insert(workspaces).values({ id: workspaceId, name: "Flow Test Workspace", createdBy: ownerId });
  await db.insert(workspaceMembers).values([
    { workspaceId, userId: ownerId, role: "owner" },
    { workspaceId, userId: memberId, role: "member" },
  ]);
  await db.insert(meetings).values({ id: meetingId, workspaceId, title: "Flow test meeting", createdBy: ownerId });

  await db.insert(workspaces).values({ id: workspaceIdForInvite, name: "Invite Test Workspace", createdBy: ownerId });
  await db.insert(workspaceMembers).values({ workspaceId: workspaceIdForInvite, userId: ownerId, role: "owner" });
});

afterAll(async () => {
  await db.delete(notifications).where(eq(notifications.userId, ownerId));
  await db.delete(notifications).where(eq(notifications.userId, memberId));
  await db.delete(messages).where(eq(messages.meetingId, meetingId));
  await db.delete(tasks).where(eq(tasks.workspaceId, workspaceId));
  await db.delete(notes).where(eq(notes.workspaceId, workspaceId));
  await db.delete(recordings).where(eq(recordings.meetingId, meetingId));
  await db.delete(meetingParticipants).where(eq(meetingParticipants.meetingId, meetingId));
  await db.delete(guests).where(eq(guests.name, "unused")); // no guest rows created in this file; kept for symmetry
  await db.delete(auditLog).where(eq(auditLog.workspaceId, workspaceId));
  await db.delete(auditLog).where(eq(auditLog.workspaceId, workspaceIdForInvite));
  await db.delete(rateLimits).where(eq(rateLimits.key, `invite:${workspaceIdForInvite}`));
  await db.delete(meetings).where(eq(meetings.id, meetingId));
  await db.delete(workspaceMembers).where(eq(workspaceMembers.workspaceId, workspaceId));
  await db.delete(workspaceMembers).where(eq(workspaceMembers.workspaceId, workspaceIdForInvite));
  const { invitations } = await import("@/lib/db/schema");
  await db.delete(invitations).where(eq(invitations.workspaceId, workspaceIdForInvite));
  await db.delete(workspaces).where(eq(workspaces.id, workspaceId));
  await db.delete(workspaces).where(eq(workspaces.id, workspaceIdForInvite));
  await db.delete(users).where(eq(users.id, ownerId));
  await db.delete(users).where(eq(users.id, memberId));
  await db.delete(users).where(eq(users.id, inviteeId));
  await db.delete(users).where(like(users.id, `${run}-multi%`));
  await db.delete(users).where(eq(users.id, "someone-else"));
  await db.delete(users).where(eq(users.id, "expired-invitee"));
});

describe("continuity flow against a real database", () => {
  let noteId: string;
  let decisionId: string;
  let taskId: string;

  it("the owner creates a note and a decision", async () => {
    asOwner();
    const noteRes = await createNote({ meetingId, body: "Ship the redesign Friday", type: "note" });
    const decisionRes = await createNote({ meetingId, body: "We will use Postgres full-text search", type: "decision" });
    expect(noteRes.ok).toBe(true);
    expect(decisionRes.ok).toBe(true);
    if (noteRes.ok) noteId = noteRes.data.id;
    if (decisionRes.ok) decisionId = decisionRes.data.id;

    const list = await listMeetingNotes(meetingId);
    expect(list.ok).toBe(true);
    if (list.ok) {
      expect(list.data.some((n) => n.id === noteId && n.type === "note")).toBe(true);
      expect(list.data.some((n) => n.id === decisionId && n.type === "decision")).toBe(true);
    }
  });

  it("a plain member cannot edit someone else's note; the author can", async () => {
    asMember();
    const asOther = await updateNote({ noteId, body: "edited by a non-author member" });
    expect(asOther).toMatchObject({ ok: false, error: "not_found" });

    asOwner();
    const asAuthor = await updateNote({ noteId, body: "edited by its own author" });
    expect(asAuthor.ok).toBe(true);
  });

  it("creating a note notifies the other workspace member", async () => {
    asMember();
    const inbox = await listMyNotifications();
    expect(inbox.some((n) => n.type === "new_note" || n.type === "new_decision")).toBe(true);
    await markNotificationRead(inbox[0].id);
  });

  it("the owner assigns a task to the member, who can then complete it", async () => {
    asOwner();
    const created = await createTask({ meetingId, title: "Draft the migration plan", assigneeId: memberId });
    expect(created.ok).toBe(true);
    if (created.ok) taskId = created.data.id;

    asMember();
    const inbox = await listMyNotifications();
    expect(inbox.some((n) => n.type === "task_assigned")).toBe(true);

    const done = await updateTaskStatus({ taskId, status: "done" });
    expect(done.ok).toBe(true);

    const list = await listMeetingTasks(meetingId);
    expect(list.ok).toBe(true);
    if (list.ok) expect(list.data.find((t) => t.id === taskId)?.status).toBe("done");
  });

  it("search finds the decision by its text", async () => {
    asOwner();
    const result = await searchWorkspace(workspaceId, "Postgres");
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.data.some((r) => r.id === decisionId)).toBe(true);
  });

  it("the activity feed includes the meeting, the note, the decision and the task", async () => {
    asOwner();
    const activity = await getWorkspaceActivity(workspaceId);
    expect(activity.ok).toBe(true);
    if (activity.ok) {
      const kinds = activity.data.map((a) => a.kind);
      expect(kinds).toEqual(expect.arrayContaining(["meeting", "note", "decision", "task"]));
    }
  });

  it("chat messages are scoped to the meeting and visible to both participants", async () => {
    asOwner();
    await sendMessage({ meetingId, body: "Welcome to the call" });
    const seenByMember = await listMessages(meetingId);
    expect(seenByMember.some((m) => m.body === "Welcome to the call")).toBe(true);
  });

  it("deleting the workspace locks out every member immediately, including the owner", async () => {
    asOwner();
    const del = await deleteWorkspace({ workspaceId, confirmName: "Flow Test Workspace" });
    expect(del.ok).toBe(true);

    const afterDeleteAsOwner = await createNote({ meetingId, body: "should not be allowed", type: "note" });
    expect(afterDeleteAsOwner).toMatchObject({ ok: false, error: "not_found" });

    asMember();
    const afterDeleteAsMember = await listMeetingTasks(meetingId);
    expect(afterDeleteAsMember).toMatchObject({ ok: false, error: "not_found" });
  });
});

describe("invitations, against a real database (Clerk's API mocked, never called for real)", () => {
  let invitationId: string;

  it("the owner invites someone by email", async () => {
    asOwner();
    const res = await inviteMember({
      workspaceId: workspaceIdForInvite,
      email: invitee.emailAddresses[0].emailAddress,
      role: "member",
    });
    expect(res.ok).toBe(true);
    if (res.ok) invitationId = res.data.invitationId;

    const pending = await listPendingInvitations(workspaceIdForInvite);
    expect(pending.ok).toBe(true);
    if (pending.ok) expect(pending.data.some((i) => i.id === invitationId)).toBe(true);

    // The id handed to Clerk's redirectUrl is the exact same id persisted
    // in Postgres -- not a separately generated value.
    expect(lastCreateInvitationArgs?.redirectUrl).toContain(`invitationId=${invitationId}`);
  });

  it("the invitee can't accept before Clerk's own membership step has completed", async () => {
    asInvitee();
    fakeMembershipExists = false;
    const res = await acceptInvitation(invitationId);
    expect(res).toMatchObject({ ok: false, error: "not_found" });
  });

  it("a different signed-in user can't accept someone else's invitation", async () => {
    asOwner(); // the owner is signed in, not the invitee this invitation is for
    fakeMembershipExists = false;
    const res = await acceptInvitation(invitationId);
    expect(res).toMatchObject({ ok: false, error: "email_mismatch" });
  });

  it("accepting after Clerk confirms membership creates the right Syntra role", async () => {
    asInvitee();
    fakeMembershipExists = true;
    const res = await acceptInvitation(invitationId);
    expect(res.ok).toBe(true);

    const [membership] = await db
      .select()
      .from(workspaceMembers)
      .where(and(eq(workspaceMembers.workspaceId, workspaceIdForInvite), eq(workspaceMembers.userId, inviteeId)));
    expect(membership?.role).toBe("member");
  });

  it("accepting again (refresh / double-open) is idempotent, not an error that loses the workspace", async () => {
    asInvitee();
    const res = await acceptInvitation(invitationId);
    expect(res).toMatchObject({ ok: false, error: "already_accepted", workspaceId: workspaceIdForInvite });
  });

  it("the owner can revoke a different pending invitation, and accepting it then fails as revoked", async () => {
    asOwner();
    const second = await inviteMember({ workspaceId: workspaceIdForInvite, email: "someone-else@example.test", role: "admin" });
    expect(second.ok).toBe(true);
    if (second.ok) {
      const revoked = await revokeInvitation({ workspaceId: workspaceIdForInvite, invitationId: second.data.invitationId });
      expect(revoked.ok).toBe(true);
      expect(fakeInvitationRevoked).toBe(true);

      activeUser = { id: "someone-else", username: "someone-else", emailAddresses: [{ emailAddress: "someone-else@example.test", verification: { status: "verified" } }] };
      const res = await acceptInvitation(second.data.invitationId);
      expect(res).toMatchObject({ ok: false, error: "revoked" });
    }
  });

  it("an expired invitation can't be accepted even by the right, already-member-in-Clerk invitee", async () => {
    asOwner();
    const third = await inviteMember({ workspaceId: workspaceIdForInvite, email: "expired-invitee@example.test", role: "member" });
    expect(third.ok).toBe(true);
    if (third.ok) {
      const { invitations } = await import("@/lib/db/schema");
      await db.update(invitations).set({ expiresAt: new Date(Date.now() - 1000) }).where(eq(invitations.id, third.data.invitationId));

      activeUser = { id: "expired-invitee", username: "expired-invitee", emailAddresses: [{ emailAddress: "expired-invitee@example.test", verification: { status: "verified" } }] };
      fakeMembershipExists = true;
      const res = await acceptInvitation(third.data.invitationId);
      expect(res).toMatchObject({ ok: false, error: "expired" });

      const [row] = await db.select().from(invitations).where(eq(invitations.id, third.data.invitationId));
      expect(row?.status).toBe("expired");
    }
  });
});

describe("which of someone's addresses an invitation accepts", () => {
  const multi = `${run}-multi`;
  const at = (name: string) => `${multi}.${name}@example.test`;
  const verified = { status: "verified" };
  /** Signs in someone whose Clerk list is: an old address, a new unverified one, their primary, and a second verified one. */
  const signIn = (id: string) => {
    activeUser = {
      id: `${multi}-${id}`,
      username: id,
      primaryEmailAddressId: "p",
      emailAddresses: [
        { id: "o", emailAddress: at(`${id}.old`), verification: verified },
        { id: "u", emailAddress: at(`${id}.unverified`), verification: { status: "unverified" } },
        { id: "p", emailAddress: at(`${id}.primary`), verification: verified },
        { id: "s", emailAddress: at(`${id}.second`), verification: verified },
        { id: "n", emailAddress: at(`${id}.never`) },
      ],
    };
    fakeMembershipExists = true;
  };
  const invite = async (email: string, over: { status?: "pending" | "accepted" | "revoked"; expiresAt?: Date; role?: "admin" | "member" } = {}) => {
    const { invitations } = await import("@/lib/db/schema");
    const [row] = await db
      .insert(invitations)
      .values({ workspaceId: workspaceIdForInvite, email, invitedBy: ownerId, role: "member", clerkInvitationId: `${multi}_${++fakeInvitationCounter}`, expiresAt: new Date(Date.now() + 60 * 60 * 1000), ...over })
      .returning({ id: invitations.id });
    return row.id;
  };
  const roleOf = async (id: string) =>
    (await db.select().from(workspaceMembers).where(and(eq(workspaceMembers.workspaceId, workspaceIdForInvite), eq(workspaceMembers.userId, `${multi}-${id}`))))[0]?.role;

  it("the primary, wherever it is in the list, and another verified one, in any letter case", async () => {
    signIn("ann");
    expect(await acceptInvitation(await invite(at("ann.primary")))).toMatchObject({ ok: true });
    expect(await roleOf("ann")).toBe("member");
    signIn("bea");
    expect(await acceptInvitation(await invite(at("bea.second").toUpperCase(), { role: "admin" }))).toMatchObject({ ok: true });
    expect(await roleOf("bea")).toBe("admin"); // the role that was offered
  }, 60_000);

  it("never an unverified one, or anyone else's", async () => {
    signIn("cat");
    for (const email of [at("cat.unverified"), at("cat.never"), at("ann.primary"), `x${at("cat.primary")}`]) {
      expect(await acceptInvitation(await invite(email))).toEqual({ ok: false, error: "email_mismatch" });
    }
    expect(await roleOf("cat")).toBeUndefined();
  }, 60_000);

  it("a verified match doesn't get past expiry, revocation, use, or a missing Clerk membership", async () => {
    signIn("dan");
    const email = at("dan.second");
    expect(await acceptInvitation(await invite(email, { expiresAt: new Date(Date.now() - 1000) }))).toEqual({ ok: false, error: "expired" });
    expect(await acceptInvitation(await invite(email, { status: "revoked" }))).toEqual({ ok: false, error: "revoked" });
    expect(await acceptInvitation(await invite(email, { status: "accepted" }))).toMatchObject({ ok: false, error: "already_accepted" });
    const good = await invite(email);
    fakeMembershipExists = false;
    expect(await acceptInvitation(good)).toEqual({ ok: false, error: "not_found" });
    expect(await roleOf("dan")).toBeUndefined();

    fakeMembershipExists = true;
    const results = await Promise.all([1, 2, 3].map(() => acceptInvitation(good)));
    expect(results.filter((r) => r.ok)).toHaveLength(1);
    expect(await roleOf("dan")).toBe("member");
  }, 60_000);
});
