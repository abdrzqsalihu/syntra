import "server-only";
import { and, eq, isNull } from "drizzle-orm";

import type { Database } from "./db/client";
import { auditLog, workspaceMembers, workspaces, type WorkspaceMember } from "./db/schema";

/**
 * Workspace-scoped authorization, per the Technical Specification's
 * Authentication and authorization specification and ADR-11 (tenant isolation).
 *
 * Every workspace-scoped mutation goes through `performWorkspaceAction` below,
 * never a direct query -- that function is the one place the `workspace_id`
 * filter is applied, so no call site can forget it.
 */

export type WorkspaceRole = "owner" | "admin" | "member";

export type WorkspaceAction =
  | "workspace.update"
  | "workspace.delete"
  | "workspace.billing"
  | "workspace.export"
  | "member.invite"
  | "member.remove"
  | "member.changeRole"
  | "member.leave"
  | "workspace.transferOwnership"
  | "auditLog.read"
  | "meeting.cancel";

/** The authorization matrix, Technical Specification §Auth, as literal code. */
const MATRIX: Record<WorkspaceAction, readonly WorkspaceRole[]> = {
  "workspace.update": ["owner", "admin"],
  "workspace.delete": ["owner"],
  "workspace.billing": ["owner"],
  "workspace.export": ["owner"],
  "member.invite": ["owner", "admin"],
  "member.remove": ["owner", "admin"],
  // Admins may change a plain member's role; changeMemberRole itself adds the
  // finer-grained rule the matrix can't express -- an admin may never target
  // another admin or the owner, only the owner can.
  "member.changeRole": ["owner", "admin"],
  // Anyone but the owner may leave; the owner transfers ownership first.
  "member.leave": ["admin", "member"],
  "workspace.transferOwnership": ["owner"],
  "auditLog.read": ["owner", "admin"],
  "meeting.cancel": ["owner", "admin"],
};

export function canPerform(role: WorkspaceRole, action: WorkspaceAction): boolean {
  return MATRIX[action].includes(role);
}

/**
 * A permission failure and a not-found failure are deliberately the same
 * error code from the caller's perspective (Technical Specification §API
 * boundaries) -- a non-member probing a workspace id they don't belong to
 * can't distinguish "doesn't exist" from "exists, but you're not in it."
 * Server actions should render both as a generic "not found" to the client;
 * `code` exists for logging/tests, not for a different user-facing message.
 */
export class WorkspaceAccessError extends Error {
  constructor(
    public readonly code: "not_found" | "forbidden",
    message: string
  ) {
    super(message);
    this.name = "WorkspaceAccessError";
  }
}

type Selectable = Pick<Database, "select">;

/**
 * A soft-deleted workspace (workspaces.deletedAt set) has no accessible
 * membership for anyone, including its former owner -- this is the single
 * chokepoint every authorization check goes through (ADR-11), so this is the
 * one place that rule needs to live. Without it, "deleting" a workspace only
 * hid it from the workspace list; every action still worked normally.
 */
export async function getWorkspaceMembership(
  db: Selectable,
  workspaceId: string,
  userId: string
): Promise<WorkspaceMember | null> {
  const [row] = await db
    .select({ member: workspaceMembers })
    .from(workspaceMembers)
    .innerJoin(workspaces, eq(workspaces.id, workspaceMembers.workspaceId))
    .where(
      and(
        eq(workspaceMembers.workspaceId, workspaceId),
        eq(workspaceMembers.userId, userId),
        isNull(workspaces.deletedAt),
        // A workspace suspended by a platform admin is closed to everyone, like a deleted one.
        isNull(workspaces.suspendedAt)
      )
    )
    .limit(1);
  return row?.member ?? null;
}

/**
 * Loads the caller's own membership -- never trusts a role passed in by the
 * caller -- and throws if they're not a member with a permitted role.
 */
export async function requireWorkspaceRole(
  db: Selectable,
  workspaceId: string,
  userId: string,
  action: WorkspaceAction
): Promise<WorkspaceMember> {
  const membership = await getWorkspaceMembership(db, workspaceId, userId);
  if (!membership) {
    throw new WorkspaceAccessError("not_found", `${userId} has no membership in ${workspaceId}`);
  }
  if (!canPerform(membership.role, action)) {
    throw new WorkspaceAccessError(
      "forbidden",
      `Role "${membership.role}" cannot perform "${action}" in ${workspaceId}`
    );
  }
  return membership;
}

/**
 * Wraps an admin-level workspace mutation: checks authorization, runs `fn`
 * inside a transaction, and writes the audit_log row in that same
 * transaction -- so authorization, the mutation, and the audit trail either
 * all happen or none do, and no call site has to remember to log anything.
 */
export async function performWorkspaceAction<T>(
  db: Database,
  params: {
    workspaceId: string;
    actorId: string;
    action: WorkspaceAction;
    targetType: string;
    targetId: string;
    metadata?: Record<string, unknown>;
  },
  fn: (tx: Database) => Promise<T>
): Promise<T> {
  return db.transaction(async (tx) => {
    await requireWorkspaceRole(tx as unknown as Selectable, params.workspaceId, params.actorId, params.action);
    const result = await fn(tx as unknown as Database);
    await tx.insert(auditLog).values({
      workspaceId: params.workspaceId,
      actorId: params.actorId,
      action: params.action,
      targetType: params.targetType,
      targetId: params.targetId,
      metadata: params.metadata ?? {},
    });
    return result;
  });
}
