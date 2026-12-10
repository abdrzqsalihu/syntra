"use server";

import { randomUUID } from "crypto";

import { clerkClient, currentUser } from "@clerk/nextjs/server";
import { and, desc, eq, gt, isNull } from "drizzle-orm";
import { z } from "zod";

import { createNotificationFor } from "@/actions/notifications.actions";
import { upsertUserFromClerk } from "@/lib/clerk-sync";
import { db } from "@/lib/db";
import { auditLog, invitations, meetings, notes, tasks, users, workspaceMembers, workspaces } from "@/lib/db/schema";
import { rateLimit } from "@/lib/rate-limit";
import {
  getWorkspaceMembership,
  performWorkspaceAction,
  requireWorkspaceRole,
  WorkspaceAccessError,
  type WorkspaceRole,
} from "@/lib/workspace-access";

/**
 * Server actions for workspaces, membership and invitations -- Technical
 * Specification §Authentication and authorization, §API boundaries.
 *
 * A note on Clerk's role vs. Syntra's role: Clerk Organizations ships two
 * built-in roles (`org:admin`, `org:member`); a third, distinct "owner" role
 * is a *custom* role, which requires Clerk's paid B2B add-on (verified during
 * the Technical Specification's research). Rather than pay for that just to
 * get a role label Clerk never actually needs to enforce anything with,
 * Syntra's own `workspace_members.role` (owner/admin/member) is the sole
 * source of truth for authorization everywhere in this app -- see
 * lib/workspace-access.ts. Clerk's org role is set to `org:admin` for every
 * membership created here purely because Clerk's API requires some value;
 * it is never read back or branched on. This is a small, deliberate revision
 * to ADR-2's original reasoning, made here because the codebase (Clerk's
 * actual default role set) exposed it -- not a silent architecture change.
 */

export type ActionErrorCode = "invalid_input" | "not_found" | "internal_error";

export type ActionResult<T> = { ok: true; data: T } | { ok: false; error: ActionErrorCode };

function err(error: ActionErrorCode): { ok: false; error: ActionErrorCode } {
  return { ok: false, error };
}

function fromCaught(e: unknown): { ok: false; error: ActionErrorCode } {
  // A forbidden and a not-found collapse to the same client-visible code --
  // Technical Specification §API boundaries: don't let a non-member
  // enumerate which workspace ids exist by the shape of the error.
  if (e instanceof WorkspaceAccessError) return err("not_found");
  console.error(e);
  return err("internal_error");
}

async function requireUser() {
  const u = await currentUser();
  if (!u) throw new Error("You need to be signed in");
  await upsertUserFromClerk(db, u);
  return u;
}

const createWorkspaceInput = z.object({ name: z.string().trim().min(1).max(100) });

export async function createWorkspace(input: unknown): Promise<ActionResult<{ id: string }>> {
  try {
    const user = await requireUser();
    const parsed = createWorkspaceInput.safeParse(input);
    if (!parsed.success) return err("invalid_input");

    const client = await clerkClient();
    const org = await client.organizations.createOrganization({
      name: parsed.data.name,
      createdBy: user.id,
    });

    await db.transaction(async (tx) => {
      await tx.insert(workspaces).values({ id: org.id, name: org.name, createdBy: user.id });
      await tx.insert(workspaceMembers).values({ workspaceId: org.id, userId: user.id, role: "owner" });
    });

    return { ok: true, data: { id: org.id } };
  } catch (e) {
    return fromCaught(e);
  }
}

export async function listMyWorkspaces(): Promise<
  ActionResult<{ id: string; name: string; role: WorkspaceRole }[]>
> {
  try {
    const user = await requireUser();
    const rows = await db
      .select({ id: workspaces.id, name: workspaces.name, role: workspaceMembers.role })
      .from(workspaceMembers)
      .innerJoin(workspaces, eq(workspaces.id, workspaceMembers.workspaceId))
      .where(and(eq(workspaceMembers.userId, user.id), isNull(workspaces.deletedAt)));
    return { ok: true, data: rows };
  } catch (e) {
    return fromCaught(e);
  }
}

export async function getWorkspace(
  workspaceId: string
): Promise<ActionResult<{ id: string; name: string; role: WorkspaceRole }>> {
  try {
    const user = await requireUser();
    const membership = await getWorkspaceMembership(db, workspaceId, user.id);
    if (!membership) return err("not_found");
    const [workspace] = await db.select().from(workspaces).where(eq(workspaces.id, workspaceId));
    if (!workspace || workspace.deletedAt) return err("not_found");
    return { ok: true, data: { id: workspace.id, name: workspace.name, role: membership.role } };
  } catch (e) {
    return fromCaught(e);
  }
}

const updateWorkspaceInput = z.object({
  workspaceId: z.string().min(1),
  name: z.string().trim().min(1).max(100),
});

export async function updateWorkspace(input: unknown): Promise<ActionResult<{ id: string }>> {
  try {
    const user = await requireUser();
    const parsed = updateWorkspaceInput.safeParse(input);
    if (!parsed.success) return err("invalid_input");
    const { workspaceId, name } = parsed.data;

    await performWorkspaceAction(
      db,
      { workspaceId, actorId: user.id, action: "workspace.update", targetType: "workspace", targetId: workspaceId },
      async (tx) => {
        await tx.update(workspaces).set({ name }).where(eq(workspaces.id, workspaceId));
        const client = await clerkClient();
        await client.organizations.updateOrganization(workspaceId, { name });
      }
    );

    return { ok: true, data: { id: workspaceId } };
  } catch (e) {
    return fromCaught(e);
  }
}

const deleteWorkspaceInput = z.object({
  workspaceId: z.string().min(1),
  // Confirmation input, per Technical Specification §API boundaries --
  // destructive action requires the name re-typed, not just a click.
  confirmName: z.string(),
});

export async function deleteWorkspace(input: unknown): Promise<ActionResult<{ id: string }>> {
  try {
    const user = await requireUser();
    const parsed = deleteWorkspaceInput.safeParse(input);
    if (!parsed.success) return err("invalid_input");
    const { workspaceId, confirmName } = parsed.data;

    await performWorkspaceAction(
      db,
      { workspaceId, actorId: user.id, action: "workspace.delete", targetType: "workspace", targetId: workspaceId },
      async (tx) => {
        const [workspace] = await tx.select().from(workspaces).where(eq(workspaces.id, workspaceId));
        if (!workspace || workspace.name !== confirmName) {
          throw new WorkspaceAccessError("not_found", "Confirmation name did not match");
        }
        // Soft-delete only -- the background hard-delete job (Technical
        // Specification §Infrastructure) is a later phase, not built yet.
        await tx.update(workspaces).set({ deletedAt: new Date() }).where(eq(workspaces.id, workspaceId));
      }
    );

    return { ok: true, data: { id: workspaceId } };
  } catch (e) {
    return fromCaught(e);
  }
}

export async function listMembers(
  workspaceId: string
): Promise<ActionResult<{ userId: string; name: string; email: string; role: WorkspaceRole }[]>> {
  try {
    const user = await requireUser();
    const membership = await getWorkspaceMembership(db, workspaceId, user.id);
    if (!membership) return err("not_found");

    const rows = await db
      .select({ userId: users.id, name: users.name, email: users.email, role: workspaceMembers.role })
      .from(workspaceMembers)
      .innerJoin(users, eq(users.id, workspaceMembers.userId))
      .where(eq(workspaceMembers.workspaceId, workspaceId));

    return { ok: true, data: rows };
  } catch (e) {
    return fromCaught(e);
  }
}

const removeMemberInput = z.object({ workspaceId: z.string().min(1), userId: z.string().min(1) });

export async function removeMember(input: unknown): Promise<ActionResult<{ userId: string }>> {
  try {
    const user = await requireUser();
    const parsed = removeMemberInput.safeParse(input);
    if (!parsed.success) return err("invalid_input");
    const { workspaceId, userId } = parsed.data;

    await performWorkspaceAction(
      db,
      { workspaceId, actorId: user.id, action: "member.remove", targetType: "workspace_member", targetId: userId },
      async (tx) => {
        const [target] = await tx
          .select()
          .from(workspaceMembers)
          .where(and(eq(workspaceMembers.workspaceId, workspaceId), eq(workspaceMembers.userId, userId)));
        if (target?.role === "owner") {
          throw new WorkspaceAccessError("forbidden", "The owner cannot be removed");
        }
        await tx
          .delete(workspaceMembers)
          .where(and(eq(workspaceMembers.workspaceId, workspaceId), eq(workspaceMembers.userId, userId)));
        const client = await clerkClient();
        await client.organizations.deleteOrganizationMembership({ organizationId: workspaceId, userId });
      }
    );

    return { ok: true, data: { userId } };
  } catch (e) {
    return fromCaught(e);
  }
}

const changeMemberRoleInput = z.object({
  workspaceId: z.string().min(1),
  userId: z.string().min(1),
  role: z.enum(["admin", "member"]), // "owner" is assigned only at creation, never reassigned here
});

export async function changeMemberRole(input: unknown): Promise<ActionResult<{ userId: string }>> {
  try {
    const user = await requireUser();
    const parsed = changeMemberRoleInput.safeParse(input);
    if (!parsed.success) return err("invalid_input");
    const { workspaceId, userId, role } = parsed.data;

    await performWorkspaceAction(
      db,
      {
        workspaceId,
        actorId: user.id,
        action: "member.changeRole",
        targetType: "workspace_member",
        targetId: userId,
        metadata: { role },
      },
      async (tx) => {
        const [target] = await tx
          .select()
          .from(workspaceMembers)
          .where(and(eq(workspaceMembers.workspaceId, workspaceId), eq(workspaceMembers.userId, userId)));
        if (target?.role === "owner") {
          throw new WorkspaceAccessError("forbidden", "The owner's role cannot be changed");
        }
        await tx
          .update(workspaceMembers)
          .set({ role })
          .where(and(eq(workspaceMembers.workspaceId, workspaceId), eq(workspaceMembers.userId, userId)));
      }
    );

    return { ok: true, data: { userId } };
  } catch (e) {
    return fromCaught(e);
  }
}

const inviteMemberInput = z.object({
  workspaceId: z.string().min(1),
  email: z.string().trim().email(),
  role: z.enum(["admin", "member"]),
});

const INVITATION_TTL_MS = 30 * 24 * 60 * 60 * 1000; // 30 days, matches Clerk's own default

export async function inviteMember(
  input: unknown
): Promise<ActionResult<{ invitationId: string }>> {
  try {
    const user = await requireUser();
    const parsed = inviteMemberInput.safeParse(input);
    if (!parsed.success) return err("invalid_input");
    const { workspaceId, email, role } = parsed.data;

    // Bounds email-sending abuse of this endpoint -- Technical Specification §Security.
    if (!rateLimit(`invite:${workspaceId}`, 30, 60 * 60 * 1000)) return err("invalid_input");

    // Generated up front so the same id can be handed to Clerk's redirectUrl
    // (a lookup reference only -- acceptInvitation never trusts it as proof
    // of anything) and persisted on the row Clerk's invitation points back to.
    const invitationId = randomUUID();

    await performWorkspaceAction(
      db,
      { workspaceId, actorId: user.id, action: "member.invite", targetType: "invitation", targetId: email },
      async (tx) => {
        const client = await clerkClient();
        const clerkInvitation = await client.organizations.createOrganizationInvitation({
          organizationId: workspaceId,
          emailAddress: email,
          role: "org:admin", // formality for Clerk's API -- see the module-level note above
          inviterUserId: user.id,
          redirectUrl: `${process.env.NEXT_PUBLIC_BASE_URL}/accept-invite?invitationId=${invitationId}`,
        });

        await tx.insert(invitations).values({
          id: invitationId,
          workspaceId,
          email,
          invitedBy: user.id,
          role,
          clerkInvitationId: clerkInvitation.id,
          expiresAt: new Date(Date.now() + INVITATION_TTL_MS),
        });
      }
    );

    return { ok: true, data: { invitationId } };
  } catch (e) {
    return fromCaught(e);
  }
}

const revokeInvitationInput = z.object({ workspaceId: z.string().min(1), invitationId: z.string().min(1) });

export async function revokeInvitation(input: unknown): Promise<ActionResult<{ invitationId: string }>> {
  try {
    const user = await requireUser();
    const parsed = revokeInvitationInput.safeParse(input);
    if (!parsed.success) return err("invalid_input");
    const { workspaceId, invitationId } = parsed.data;

    await performWorkspaceAction(
      db,
      { workspaceId, actorId: user.id, action: "member.invite", targetType: "invitation", targetId: invitationId },
      async (tx) => {
        const [invitation] = await tx.select().from(invitations).where(eq(invitations.id, invitationId));
        if (!invitation || invitation.workspaceId !== workspaceId) {
          throw new WorkspaceAccessError("not_found", "Invitation not found in this workspace");
        }
        const client = await clerkClient();
        await client.organizations.revokeOrganizationInvitation({
          organizationId: workspaceId,
          invitationId: invitation.clerkInvitationId,
          requestingUserId: user.id,
        });
        await tx.update(invitations).set({ status: "revoked" }).where(eq(invitations.id, invitationId));
      }
    );

    return { ok: true, data: { invitationId } };
  } catch (e) {
    return fromCaught(e);
  }
}

export async function listPendingInvitations(
  workspaceId: string
): Promise<ActionResult<{ id: string; email: string; role: WorkspaceRole; expiresAt: Date }[]>> {
  try {
    const user = await requireUser();
    const membership = await getWorkspaceMembership(db, workspaceId, user.id);
    if (!membership) return err("not_found");

    const rows = await db
      .select({
        id: invitations.id,
        email: invitations.email,
        role: invitations.role,
        expiresAt: invitations.expiresAt,
      })
      .from(invitations)
      .where(and(eq(invitations.workspaceId, workspaceId), eq(invitations.status, "pending")));

    return { ok: true, data: rows };
  } catch (e) {
    return fromCaught(e);
  }
}

export type AcceptInvitationErrorCode =
  | ActionErrorCode
  | "expired"
  | "revoked"
  | "already_accepted"
  | "email_mismatch";

export type AcceptInvitationResult =
  | { ok: true; data: { workspaceId: string } }
  | { ok: false; error: AcceptInvitationErrorCode; workspaceId?: string };

/**
 * Called by the UI after Clerk's own invitation-accept redirect returns to
 * the app. The invitationId is only a lookup key -- every fact it implies
 * (who the invitee is, whether the invite is still live, which workspace it
 * grants) is re-verified here against the signed-in Clerk user and the DB
 * row, never trusted from the caller. Confirms Clerk now shows the caller as
 * an org member, then creates the `workspace_members` row with the *Syntra*
 * role stored on the invitation (not Clerk's placeholder role) -- see the
 * module-level note.
 *
 * The status transition is a single conditional UPDATE ("claim" the
 * invitation only if it's still pending and unexpired), so concurrent or
 * repeated calls -- a double-open, a refresh, a race between two tabs -- can
 * only ever let one caller through; everyone else lands on already_accepted.
 */
export async function acceptInvitation(invitationId: string): Promise<AcceptInvitationResult> {
  try {
    const user = await requireUser();
    const [invitation] = await db.select().from(invitations).where(eq(invitations.id, invitationId));
    if (!invitation) return { ok: false, error: "not_found" };

    const userEmail = user.emailAddresses[0]?.emailAddress?.toLowerCase();
    if (!userEmail || invitation.email.toLowerCase() !== userEmail) {
      return { ok: false, error: "email_mismatch" };
    }
    if (invitation.status === "accepted") {
      return { ok: false, error: "already_accepted", workspaceId: invitation.workspaceId };
    }
    if (invitation.status === "revoked") return { ok: false, error: "revoked" };
    if (invitation.status !== "pending") return { ok: false, error: "not_found" };
    if (invitation.expiresAt.getTime() < Date.now()) {
      await db
        .update(invitations)
        .set({ status: "expired" })
        .where(and(eq(invitations.id, invitationId), eq(invitations.status, "pending")));
      return { ok: false, error: "expired" };
    }

    const client = await clerkClient();
    const memberships = await client.users.getOrganizationMembershipList({ userId: user.id });
    const isClerkMember = memberships.data.some((m) => m.organization.id === invitation.workspaceId);
    if (!isClerkMember) return { ok: false, error: "not_found" }; // Clerk's own accept step hasn't completed yet

    let claimed = false;
    await db.transaction(async (tx) => {
      const rows = await tx
        .update(invitations)
        .set({ status: "accepted", acceptedAt: new Date() })
        .where(
          and(
            eq(invitations.id, invitationId),
            eq(invitations.status, "pending"),
            gt(invitations.expiresAt, new Date())
          )
        )
        .returning({ id: invitations.id });
      if (rows.length === 0) return;
      claimed = true;
      await tx
        .insert(workspaceMembers)
        .values({ workspaceId: invitation.workspaceId, userId: user.id, role: invitation.role })
        .onConflictDoNothing();
    });

    if (!claimed) {
      // Someone else (a concurrent request, or this same request retried)
      // already won the claim between our check above and the transaction.
      const [fresh] = await db.select().from(invitations).where(eq(invitations.id, invitationId));
      if (fresh?.status === "accepted") {
        return { ok: false, error: "already_accepted", workspaceId: fresh.workspaceId };
      }
      if (fresh?.status === "revoked") return { ok: false, error: "revoked" };
      if (fresh && fresh.status === "pending" && fresh.expiresAt.getTime() < Date.now()) {
        return { ok: false, error: "expired" };
      }
      return { ok: false, error: "not_found" };
    }

    await createNotificationFor(invitation.invitedBy, "workspace_invite_accepted", {
      workspaceId: invitation.workspaceId,
      email: invitation.email,
    });

    return { ok: true, data: { workspaceId: invitation.workspaceId } };
  } catch (e) {
    return fromCaught(e);
  }
}

export type ActivityItem =
  | { kind: "meeting"; id: string; title: string; at: Date }
  | { kind: "note"; id: string; meetingId: string; title: string; authorName: string; at: Date }
  | { kind: "decision"; id: string; meetingId: string; title: string; authorName: string; at: Date }
  | { kind: "task"; id: string; meetingId: string | null; title: string; at: Date };

/** The workspace Overview feed: a reverse-chronological merge of meetings, notes, decisions and tasks. */
export async function getWorkspaceActivity(workspaceId: string): Promise<ActionResult<ActivityItem[]>> {
  try {
    const user = await requireUser();
    const membership = await getWorkspaceMembership(db, workspaceId, user.id);
    if (!membership) return err("not_found");

    const [meetingRows, noteRows, taskRows] = await Promise.all([
      db
        .select({ id: meetings.id, title: meetings.title, at: meetings.scheduledAt, ended: meetings.endedAt })
        .from(meetings)
        .where(eq(meetings.workspaceId, workspaceId))
        .limit(20),
      db
        .select({
          id: notes.id,
          meetingId: notes.meetingId,
          type: notes.type,
          body: notes.body,
          authorName: users.name,
          at: notes.createdAt,
        })
        .from(notes)
        .innerJoin(users, eq(users.id, notes.authorId))
        .where(and(eq(notes.workspaceId, workspaceId), eq(notes.status, "published")))
        .limit(20),
      db
        .select({ id: tasks.id, meetingId: tasks.meetingId, title: tasks.title, at: tasks.createdAt })
        .from(tasks)
        .where(eq(tasks.workspaceId, workspaceId))
        .limit(20),
    ]);

    const items: ActivityItem[] = [
      ...meetingRows.map((m) => ({ kind: "meeting" as const, id: m.id, title: m.title, at: m.ended ?? m.at ?? new Date(0) })),
      ...noteRows.map((n) => ({
        kind: (n.type === "decision" ? "decision" : "note") as "decision" | "note",
        id: n.id,
        meetingId: n.meetingId,
        title: n.body.length > 140 ? `${n.body.slice(0, 140)}…` : n.body,
        authorName: n.authorName,
        at: n.at,
      })),
      ...taskRows.map((t) => ({ kind: "task" as const, id: t.id, meetingId: t.meetingId, title: t.title, at: t.at })),
    ];

    items.sort((a, b) => b.at.getTime() - a.at.getTime());
    return { ok: true, data: items.slice(0, 30) };
  } catch (e) {
    return fromCaught(e);
  }
}

export async function listWorkspaceMeetings(workspaceId: string): Promise<
  ActionResult<{ id: string; title: string; scheduledAt: Date | null; endedAt: Date | null }[]>
> {
  try {
    const user = await requireUser();
    const membership = await getWorkspaceMembership(db, workspaceId, user.id);
    if (!membership) return err("not_found");

    const rows = await db
      .select({ id: meetings.id, title: meetings.title, scheduledAt: meetings.scheduledAt, endedAt: meetings.endedAt })
      .from(meetings)
      .where(eq(meetings.workspaceId, workspaceId));

    return { ok: true, data: rows };
  } catch (e) {
    return fromCaught(e);
  }
}

export async function listAuditLog(
  workspaceId: string
): Promise<ActionResult<{ id: string; actorId: string | null; action: string; targetType: string; targetId: string; createdAt: Date }[]>> {
  try {
    const user = await requireUser();
    await requireWorkspaceRole(db, workspaceId, user.id, "auditLog.read");

    const rows = await db
      .select()
      .from(auditLog)
      .where(eq(auditLog.workspaceId, workspaceId))
      .orderBy(desc(auditLog.createdAt))
      .limit(50);

    return { ok: true, data: rows };
  } catch (e) {
    return fromCaught(e);
  }
}
