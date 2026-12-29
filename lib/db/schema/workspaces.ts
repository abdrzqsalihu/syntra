import { relations } from "drizzle-orm";
import { index, pgTable, primaryKey, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";

import { invitationStatusEnum, workspacePlanEnum, workspaceRoleEnum } from "./enums";
import { users } from "./users";

/**
 * A persistent team/project space, 1:1 with a Clerk Organization. Clerk owns
 * membership; this row (and workspace_members, below) is a mirror kept for
 * joins that don't need a Clerk API round-trip.
 */
export const workspaces = pgTable("workspaces", {
  id: text("id").primaryKey(), // Clerk organization id
  name: text("name").notNull(),
  plan: workspacePlanEnum("plan").notNull().default("free"),
  createdBy: text("created_by")
    .notNull()
    .references(() => users.id),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  // Soft-delete marker; a background job hard-deletes after a 30-day grace period
  // (Technical Specification, Database and Security sections).
  deletedAt: timestamp("deleted_at", { withTimezone: true }),
  // Platform admin suspension: members lose access until restored.
  suspendedAt: timestamp("suspended_at", { withTimezone: true }),
});

/**
 * Mirrors Clerk Organization membership locally for role-based queries.
 * A live mirror, not history -- hard-deleted immediately on membership removal.
 * meeting_participants (meetings schema) is the historical record.
 */
export const workspaceMembers = pgTable(
  "workspace_members",
  {
    workspaceId: text("workspace_id")
      .notNull()
      .references(() => workspaces.id),
    userId: text("user_id")
      .notNull()
      .references(() => users.id),
    role: workspaceRoleEnum("role").notNull(),
    joinedAt: timestamp("joined_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.workspaceId, t.userId] }),
    index("workspace_members_user_id_idx").on(t.userId),
  ]
);

/**
 * A pending invite -- a distinct lifecycle stage from workspace_members.
 * Issuance and the actual invite link/token are Clerk's; clerkInvitationId
 * mirrors Clerk's own invitation id purely so pending invites can be listed
 * without a Clerk API call (Technical Specification, Auth section).
 */
export const invitations = pgTable(
  "invitations",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    workspaceId: text("workspace_id")
      .notNull()
      .references(() => workspaces.id),
    email: text("email").notNull(),
    invitedBy: text("invited_by")
      .notNull()
      .references(() => users.id),
    role: workspaceRoleEnum("role").notNull(),
    clerkInvitationId: text("clerk_invitation_id").notNull(),
    status: invitationStatusEnum("status").notNull().default("pending"),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    acceptedAt: timestamp("accepted_at", { withTimezone: true }),
  },
  (t) => [
    index("invitations_workspace_email_idx").on(t.workspaceId, t.email),
    uniqueIndex("invitations_clerk_invitation_id_idx").on(t.clerkInvitationId),
  ]
);

export const workspacesRelations = relations(workspaces, ({ many }) => ({
  members: many(workspaceMembers),
  invitations: many(invitations),
}));

export const workspaceMembersRelations = relations(workspaceMembers, ({ one }) => ({
  workspace: one(workspaces, {
    fields: [workspaceMembers.workspaceId],
    references: [workspaces.id],
  }),
  user: one(users, { fields: [workspaceMembers.userId], references: [users.id] }),
}));

export type Workspace = typeof workspaces.$inferSelect;
export type NewWorkspace = typeof workspaces.$inferInsert;
export type WorkspaceMember = typeof workspaceMembers.$inferSelect;
export type NewWorkspaceMember = typeof workspaceMembers.$inferInsert;
export type Invitation = typeof invitations.$inferSelect;
export type NewInvitation = typeof invitations.$inferInsert;
