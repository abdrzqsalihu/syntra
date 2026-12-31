"use server";

import { randomUUID } from "crypto";

import { clerkClient, currentUser } from "@clerk/nextjs/server";
import { and, desc, eq, gt, isNull, or, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { z } from "zod";

import { createNotificationFor } from "@/lib/notify";
import { restoreWorkspace, softDeleteWorkspace } from "@/lib/account-lifecycle";
import { assertCanAddMember, assertCanCreateWorkspace, EntitlementError } from "@/lib/billing/entitlements";
import { LIFECYCLE } from "@/lib/billing/plans";
import { describeAuditEntry } from "@/lib/activity-labels";
import { memberCanReadNotes } from "@/lib/notes-access";
import { isClerkMember, normalizeEmail, upsertUserFromClerk, verifiedEmailsOf } from "@/lib/clerk-sync";
import { displayNameOf } from "@/lib/display-name";
import { db } from "@/lib/db";
import type { Database } from "@/lib/db/client";
import { auditLog, invitations, meetings, notes, notifications, tasks, users, workspaceMembers, workspaces } from "@/lib/db/schema";
import { revokeWorkspaceCallsFor } from "@/lib/meetingAccess";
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

export type ActionErrorCode = "invalid_input" | "not_found" | "internal_error" | "limit_reached";

/** `message` is set only for limit_reached: a plan limit, explained in words the UI can show as-is. */
export type ActionResult<T> = { ok: true; data: T } | { ok: false; error: ActionErrorCode; message?: string };

function err(error: ActionErrorCode): { ok: false; error: ActionErrorCode } {
  return { ok: false, error };
}

function fromCaught(e: unknown): { ok: false; error: ActionErrorCode; message?: string } {
  if (e instanceof EntitlementError) return { ok: false, error: "limit_reached", message: e.message };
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
    await assertCanCreateWorkspace(user.id);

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
        // Soft delete: inaccessible at once, restorable by the owner for
        // LIFECYCLE.workspacePurgeDays, then purged by the scheduled job
        // (lib/account-lifecycle.ts runLifecycleSweep).
        await tx.update(workspaces).set({ deletedAt: new Date() }).where(eq(workspaces.id, workspaceId));
      }
    );
    // Stops a Team subscription so a deleted workspace is never billed again.
    await softDeleteWorkspace(workspaceId, user.id);

    return { ok: true, data: { id: workspaceId } };
  } catch (e) {
    return fromCaught(e);
  }
}

/** Workspaces the caller owned and deleted, still inside the restore window. */
export async function listDeletedWorkspaces(): Promise<ActionResult<{ id: string; name: string; deletedAt: Date; purgeAt: Date }[]>> {
  try {
    const user = await requireUser();
    const rows = await db
      .select({ id: workspaces.id, name: workspaces.name, deletedAt: workspaces.deletedAt })
      .from(workspaceMembers)
      .innerJoin(workspaces, eq(workspaces.id, workspaceMembers.workspaceId))
      .where(and(eq(workspaceMembers.userId, user.id), eq(workspaceMembers.role, "owner")));
    const windowMs = LIFECYCLE.workspacePurgeDays * 86_400_000;
    return {
      ok: true,
      data: rows
        .filter((r): r is { id: string; name: string; deletedAt: Date } => !!r.deletedAt && r.deletedAt.getTime() + windowMs > Date.now())
        .map((r) => ({ ...r, purgeAt: new Date(r.deletedAt.getTime() + windowMs) })),
    };
  } catch (e) {
    return fromCaught(e);
  }
}

/** Owner only: bring back a deleted workspace inside the restore window. Billing is not restarted automatically. */
export async function restoreDeletedWorkspace(workspaceId: string): Promise<ActionResult<{ id: string }>> {
  try {
    const user = await requireUser();
    const [m] = await db
      .select({ role: workspaceMembers.role })
      .from(workspaceMembers)
      .where(and(eq(workspaceMembers.workspaceId, workspaceId), eq(workspaceMembers.userId, user.id)));
    if (m?.role !== "owner") return err("not_found");
    await assertCanCreateWorkspace(user.id);
    if (!(await restoreWorkspace(workspaceId))) return err("not_found");
    await db.insert(auditLog).values({ workspaceId, actorId: user.id, action: "workspace.restore", targetType: "workspace", targetId: workspaceId });
    return { ok: true, data: { id: workspaceId } };
  } catch (e) {
    return fromCaught(e);
  }
}

export async function listMembers(
  workspaceId: string
): Promise<
  ActionResult<{ userId: string; name: string; email: string; role: WorkspaceRole; imageUrl: string | null; joinedAt: Date }[]>
> {
  try {
    const user = await requireUser();
    const membership = await getWorkspaceMembership(db, workspaceId, user.id);
    if (!membership) return err("not_found");

    const rows = await db
      .select({
        userId: users.id,
        name: users.name,
        email: users.email,
        role: workspaceMembers.role,
        imageUrl: users.imageUrl,
        joinedAt: workspaceMembers.joinedAt,
      })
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
    await revokeWorkspaceCallsFor(workspaceId, userId).catch((e) => console.error("revoking call access failed", workspaceId, e));

    return { ok: true, data: { userId } };
  } catch (e) {
    return fromCaught(e);
  }
}

const workspaceIdInput = z.object({ workspaceId: z.string().min(1) });

/** A member or admin leaves. The owner can't: they transfer ownership (or delete the workspace) first. */
export async function leaveWorkspace(input: unknown): Promise<ActionResult<{ workspaceId: string }>> {
  try {
    const user = await requireUser();
    const parsed = workspaceIdInput.safeParse(input);
    if (!parsed.success) return err("invalid_input");
    const { workspaceId } = parsed.data;
    await performWorkspaceAction(
      db,
      { workspaceId, actorId: user.id, action: "member.leave", targetType: "workspace_member", targetId: user.id },
      async (tx) => {
        await tx.delete(workspaceMembers).where(and(eq(workspaceMembers.workspaceId, workspaceId), eq(workspaceMembers.userId, user.id)));
        const client = await clerkClient();
        await client.organizations.deleteOrganizationMembership({ organizationId: workspaceId, userId: user.id }).catch((e: { status?: number }) => {
          if (e?.status !== 404) throw e;
        });
      }
    );
    await revokeWorkspaceCallsFor(workspaceId, user.id).catch((e) => console.error("revoking call access failed", workspaceId, e));
    return { ok: true, data: { workspaceId } };
  } catch (e) {
    return fromCaught(e);
  }
}

const transferInput = z.object({ workspaceId: z.string().min(1), userId: z.string().min(1) });

/**
 * Owner hands the workspace to another member, who becomes owner (and its
 * billing manager); the previous owner stays on as an admin. A Team
 * subscription carries on unchanged, including its payment method, which
 * the new owner can replace from the billing portal.
 */
export async function transferOwnership(input: unknown): Promise<ActionResult<{ userId: string }>> {
  try {
    const user = await requireUser();
    const parsed = transferInput.safeParse(input);
    if (!parsed.success) return err("invalid_input");
    const { workspaceId, userId } = parsed.data;
    if (userId === user.id) return err("invalid_input");
    // The new owner needs room to own it, unless the workspace pays for itself on Team.
    const { workspacePlan } = await import("@/lib/billing/entitlements");
    if ((await workspacePlan(workspaceId)).plan !== "team") await assertCanCreateWorkspace(userId).catch((e) => {
      if (e instanceof EntitlementError) throw new EntitlementError(e.code, "They already own a workspace on their plan, so they can't take this one unless it moves to Team.", e.owner);
      throw e;
    });
    await performWorkspaceAction(
      db,
      { workspaceId, actorId: user.id, action: "workspace.transferOwnership", targetType: "workspace_member", targetId: userId },
      async (tx) => {
        const [target] = await tx.select().from(workspaceMembers).where(and(eq(workspaceMembers.workspaceId, workspaceId), eq(workspaceMembers.userId, userId)));
        if (!target) throw new WorkspaceAccessError("not_found", "Not a member of this workspace");
        await tx.update(workspaceMembers).set({ role: "owner" }).where(and(eq(workspaceMembers.workspaceId, workspaceId), eq(workspaceMembers.userId, userId)));
        await tx.update(workspaceMembers).set({ role: "admin" }).where(and(eq(workspaceMembers.workspaceId, workspaceId), eq(workspaceMembers.userId, user.id)));
        await tx.update(workspaces).set({ createdBy: userId }).where(eq(workspaces.id, workspaceId));
      }
    );
    const [ws] = await db.select({ name: workspaces.name }).from(workspaces).where(eq(workspaces.id, workspaceId));
    await createNotificationFor(userId, "workspace_owner_transferred", { workspaceId, workspaceName: ws?.name ?? "a workspace", fromName: displayNameOf(user) }).catch(() => {});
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

    // A snapshot only, purely for the audit/activity entry ("changed from X
    // to Y") -- the transaction below re-reads and re-validates the real
    // target row itself, so a stale snapshot here can't weaken enforcement.
    const [targetSnapshot] = await db
      .select({ role: workspaceMembers.role })
      .from(workspaceMembers)
      .where(and(eq(workspaceMembers.workspaceId, workspaceId), eq(workspaceMembers.userId, userId)));

    await performWorkspaceAction(
      db,
      {
        workspaceId,
        actorId: user.id,
        action: "member.changeRole",
        targetType: "workspace_member",
        targetId: userId,
        metadata: { role, previousRole: targetSnapshot?.role },
      },
      async (tx) => {
        const [actor] = await tx
          .select()
          .from(workspaceMembers)
          .where(and(eq(workspaceMembers.workspaceId, workspaceId), eq(workspaceMembers.userId, user.id)));
        const [target] = await tx
          .select()
          .from(workspaceMembers)
          .where(and(eq(workspaceMembers.workspaceId, workspaceId), eq(workspaceMembers.userId, userId)));
        if (!target) throw new WorkspaceAccessError("not_found", "Not a member of this workspace");
        if (target.role === "owner") {
          throw new WorkspaceAccessError("forbidden", "The owner's role cannot be changed");
        }
        // An admin may only act on plain members -- never on another admin,
        // and never escalate someone to owner (the input schema already
        // forbids that value). Only the owner may change an admin's role.
        if (actor?.role === "admin" && target.role === "admin") {
          throw new WorkspaceAccessError("forbidden", "Admins cannot change another admin's role");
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
  email: z.string().trim().toLowerCase().email(),
  role: z.enum(["admin", "member"]),
});

const INVITATION_TTL_MS = 30 * 24 * 60 * 60 * 1000; // 30 days, matches Clerk's own default

/**
 * Shared by inviteMember and resendInvitation -- a resend has no dedicated
 * Clerk endpoint (the installed Backend SDK's OrganizationApi only has
 * create/get/list/revoke), so "resend" is really "revoke, then create a
 * fresh one" and the creation half is identical either way.
 */
async function createInvitationRow(
  tx: Database,
  params: { workspaceId: string; email: string; role: WorkspaceRole; invitedBy: string }
): Promise<string> {
  const { workspaceId, email, role, invitedBy } = params;
  const invitationId = randomUUID();
  const client = await clerkClient();
  const clerkInvitation = await client.organizations.createOrganizationInvitation({
    organizationId: workspaceId,
    emailAddress: email,
    role: "org:admin", // formality for Clerk's API -- see the module-level note above
    inviterUserId: invitedBy,
    redirectUrl: `${process.env.NEXT_PUBLIC_BASE_URL}/accept-invite?invitationId=${invitationId}`,
  });

  await tx.insert(invitations).values({
    id: invitationId,
    workspaceId,
    email,
    invitedBy,
    role: role as "admin" | "member",
    clerkInvitationId: clerkInvitation.id,
    expiresAt: new Date(Date.now() + INVITATION_TTL_MS),
  });

  // A nice-to-have in-app heads-up for an invitee who already has a Syntra
  // account under that email -- they still have to use the emailed link to
  // actually accept (only Clerk's ticket proves the email), so this links to
  // the dashboard, not to the invite itself.
  const [existingUser] = await tx.select({ id: users.id }).from(users).where(eq(users.email, email.toLowerCase()));
  if (existingUser) {
    const [workspace] = await tx.select({ name: workspaces.name }).from(workspaces).where(eq(workspaces.id, workspaceId));
    await tx.insert(notifications).values({
      userId: existingUser.id,
      type: "invitation_received",
      payload: { workspaceId, workspaceName: workspace?.name ?? "a workspace" },
    });
  }

  return invitationId;
}

export async function inviteMember(
  input: unknown
): Promise<ActionResult<{ invitationId: string }>> {
  try {
    const user = await requireUser();
    const parsed = inviteMemberInput.safeParse(input);
    if (!parsed.success) return err("invalid_input");
    const { workspaceId, email, role } = parsed.data;

    // Bounds email-sending abuse of this endpoint -- Technical Specification §Security.
    if (!(await rateLimit(`invite:${workspaceId}`, 30, 60 * 60 * 1000))) return err("invalid_input");

    // Prevent a second active invitation for the same email -- resendInvitation
    // is the only sanctioned way to replace a still-pending one.
    const [existingPending] = await db
      .select({ id: invitations.id })
      .from(invitations)
      .where(and(eq(invitations.workspaceId, workspaceId), eq(sql`lower(${invitations.email})`, email), eq(invitations.status, "pending")));
    if (existingPending) return err("invalid_input");
    await assertCanAddMember(workspaceId);

    const invitationId = await performWorkspaceAction(
      db,
      { workspaceId, actorId: user.id, action: "member.invite", targetType: "invitation", targetId: email },
      (tx) => createInvitationRow(tx, { workspaceId, email, role, invitedBy: user.id })
    );

    return { ok: true, data: { invitationId } };
  } catch (e) {
    return fromCaught(e);
  }
}

const resendInvitationInput = z.object({ workspaceId: z.string().min(1), invitationId: z.string().min(1) });

/**
 * Clerk has no "resend" endpoint for an organization invitation -- verified
 * against the installed @clerk/backend types (create/get/list/revoke only).
 * So this revokes the old one (if Clerk still has it as pending) and issues
 * a brand-new invitation + redirectUrl + Syntra invitation row for the same
 * email/role/workspace, replacing rather than duplicating the old record.
 */
export async function resendInvitation(
  input: unknown
): Promise<ActionResult<{ invitationId: string }>> {
  try {
    const user = await requireUser();
    const parsed = resendInvitationInput.safeParse(input);
    if (!parsed.success) return err("invalid_input");
    const { workspaceId, invitationId } = parsed.data;

    // Step 1: atomically claim the old invitation (pending or expired only)
    // and revoke it, then let that COMMIT on its own before step 2 ever
    // runs. Two reasons it's split like this rather than one transaction:
    //  - The claim itself must be atomic (a conditional UPDATE, not a
    //    SELECT-then-check-then-UPDATE) so two concurrent resend requests on
    //    the same invitation can't both pass validation and each go on to
    //    create a separate new invitation for the same email.
    //  - Clerk's revoke call is a real, irreversible side effect. If it
    //    succeeds but step 2 (creating the replacement) then fails, this
    //    step's "old invitation revoked" state must still survive -- a
    //    rollback here would leave our DB believing a link Clerk already
    //    killed is still valid.
    const old = await performWorkspaceAction(
      db,
      { workspaceId, actorId: user.id, action: "member.invite", targetType: "invitation", targetId: invitationId },
      async (tx) => {
        const claimed = await tx
          .update(invitations)
          .set({ status: "revoked" })
          .where(
            and(
              eq(invitations.id, invitationId),
              eq(invitations.workspaceId, workspaceId),
              or(eq(invitations.status, "pending"), eq(invitations.status, "expired"))
            )
          )
          .returning({ email: invitations.email, role: invitations.role, clerkInvitationId: invitations.clerkInvitationId });
        if (claimed.length === 0) {
          const [fresh] = await tx.select().from(invitations).where(eq(invitations.id, invitationId));
          if (!fresh || fresh.workspaceId !== workspaceId) {
            throw new WorkspaceAccessError("not_found", "Invitation not found in this workspace");
          }
          if (fresh.status === "accepted") {
            throw new WorkspaceAccessError("forbidden", "This invitation has already been accepted");
          }
          throw new WorkspaceAccessError("forbidden", "This invitation was already revoked or is being resent");
        }

        const client = await clerkClient();
        try {
          await client.organizations.revokeOrganizationInvitation({
            organizationId: workspaceId,
            invitationId: claimed[0].clerkInvitationId,
            requestingUserId: user.id,
          });
        } catch {
          // Clerk may already consider it gone (expired on its side, etc.)
          // -- fine, we're superseding it either way.
        }
        return claimed[0];
      }
    );

    // Step 2: create the replacement. If this throws, the old invitation
    // stays correctly revoked from step 1 -- the caller sees an error and
    // can retry (which will just invite fresh, since there's no longer a
    // conflicting pending row), rather than the system silently disagreeing
    // with Clerk about whether the old link still works.
    const newInvitationId = await performWorkspaceAction(
      db,
      { workspaceId, actorId: user.id, action: "member.invite", targetType: "invitation", targetId: old.email },
      (tx) => createInvitationRow(tx, { workspaceId, email: old.email, role: old.role, invitedBy: user.id })
    );

    return { ok: true, data: { invitationId: newInvitationId } };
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

    // Any address they have verified, primary or not; an unverified one proves nothing.
    if (!verifiedEmailsOf(user).includes(normalizeEmail(invitation.email))) {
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

    if (!(await isClerkMember(user.id, invitation.workspaceId))) return { ok: false, error: "not_found" }; // Clerk's own accept step hasn't completed yet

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
  | { kind: "task"; id: string; meetingId: string | null; title: string; at: Date }
  | { kind: "member"; id: string; title: string; at: Date };

// Which audit actions are meaningful enough to surface in the lighter,
// day-to-day Recent Activity feed -- deliberately a small allowlist, not
// every row the full Audit Log shows, so this stays a highlight reel rather
// than becoming a second copy of that log (per the product's intent here).
const ACTIVITY_WORTHY_AUDIT_ACTIONS = new Set(["member.invite", "member.remove", "member.changeRole"]);

/** The workspace Overview feed: a reverse-chronological merge of meetings, notes, decisions, tasks and the most relevant membership events. */
export async function getWorkspaceActivity(workspaceId: string): Promise<ActionResult<ActivityItem[]>> {
  try {
    const user = await requireUser();
    const membership = await getWorkspaceMembership(db, workspaceId, user.id);
    if (!membership) return err("not_found");

    const actorUsers = alias(users, "activity_actor_users");
    const targetUsers = alias(users, "activity_target_users");

    const [meetingRows, noteRows, taskRows, auditRows] = await Promise.all([
      db
        .select({ id: meetings.id, title: meetings.title, at: meetings.scheduledAt, ended: meetings.endedAt, created: meetings.createdAt })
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
          createdBy: meetings.createdBy,
          notesVisibility: meetings.notesVisibility,
          notesAccess: meetings.notesAccess,
        })
        .from(notes)
        .innerJoin(users, eq(users.id, notes.authorId))
        .innerJoin(meetings, eq(meetings.id, notes.meetingId))
        .where(and(eq(notes.workspaceId, workspaceId), eq(notes.status, "published")))
        .limit(20),
      db
        .select({ id: tasks.id, meetingId: tasks.meetingId, title: tasks.title, at: tasks.createdAt })
        .from(tasks)
        .where(eq(tasks.workspaceId, workspaceId))
        .limit(20),
      db
        .select({
          id: auditLog.id,
          action: auditLog.action,
          targetType: auditLog.targetType,
          targetId: auditLog.targetId,
          metadata: auditLog.metadata,
          actorName: actorUsers.name,
          targetName: targetUsers.name,
          at: auditLog.createdAt,
        })
        .from(auditLog)
        .leftJoin(actorUsers, eq(actorUsers.id, auditLog.actorId))
        .leftJoin(targetUsers, eq(targetUsers.id, auditLog.targetId))
        .where(eq(auditLog.workspaceId, workspaceId))
        .orderBy(desc(auditLog.createdAt))
        .limit(10),
    ]);

    const items: ActivityItem[] = [
      ...meetingRows.map((m) => ({ kind: "meeting" as const, id: m.id, title: m.title, at: m.ended ?? m.at ?? m.created })),
      // Notes from meetings whose notes are restricted only appear for the people allowed to read them.
      ...noteRows.filter((n) => memberCanReadNotes(n, user.id)).map((n) => ({
        kind: (n.type === "decision" ? "decision" : "note") as "decision" | "note",
        id: n.id,
        meetingId: n.meetingId,
        title: n.body.length > 140 ? `${n.body.slice(0, 140)}…` : n.body,
        authorName: n.authorName,
        at: n.at,
      })),
      ...taskRows.map((t) => ({ kind: "task" as const, id: t.id, meetingId: t.meetingId, title: t.title, at: t.at })),
      ...auditRows
        .filter((a) => ACTIVITY_WORTHY_AUDIT_ACTIONS.has(a.action))
        .map((a) => ({ kind: "member" as const, id: a.id, title: describeAuditEntry(a), at: a.at })),
    ];

    items.sort((a, b) => b.at.getTime() - a.at.getTime());
    return { ok: true, data: items.slice(0, 30) };
  } catch (e) {
    return fromCaught(e);
  }
}

export async function listWorkspaceMeetings(workspaceId: string): Promise<
  ActionResult<
    { id: string; title: string; createdAt: Date; scheduledAt: Date | null; startedAt: Date | null; endedAt: Date | null; cancelledAt: Date | null }[]
  >
> {
  try {
    const user = await requireUser();
    const membership = await getWorkspaceMembership(db, workspaceId, user.id);
    if (!membership) return err("not_found");

    const rows = await db
      .select({
        id: meetings.id,
        title: meetings.title,
        createdAt: meetings.createdAt,
        scheduledAt: meetings.scheduledAt,
        startedAt: meetings.startedAt,
        endedAt: meetings.endedAt,
        cancelledAt: meetings.cancelledAt,
      })
      .from(meetings)
      .where(eq(meetings.workspaceId, workspaceId));

    return { ok: true, data: rows };
  } catch (e) {
    return fromCaught(e);
  }
}

export async function listAuditLog(
  workspaceId: string
): Promise<ActionResult<{ id: string; summary: string; createdAt: Date }[]>> {
  try {
    const user = await requireUser();
    await requireWorkspaceRole(db, workspaceId, user.id, "auditLog.read");

    const actorUsers = alias(users, "audit_actor_users");
    const targetUsers = alias(users, "audit_target_users");

    const rows = await db
      .select({
        id: auditLog.id,
        action: auditLog.action,
        targetType: auditLog.targetType,
        targetId: auditLog.targetId,
        metadata: auditLog.metadata,
        actorName: actorUsers.name,
        targetName: targetUsers.name,
        createdAt: auditLog.createdAt,
      })
      .from(auditLog)
      .leftJoin(actorUsers, eq(actorUsers.id, auditLog.actorId))
      .leftJoin(targetUsers, eq(targetUsers.id, auditLog.targetId))
      .where(eq(auditLog.workspaceId, workspaceId))
      .orderBy(desc(auditLog.createdAt))
      .limit(50);

    return { ok: true, data: rows.map((r) => ({ id: r.id, summary: describeAuditEntry(r), createdAt: r.createdAt })) };
  } catch (e) {
    return fromCaught(e);
  }
}
