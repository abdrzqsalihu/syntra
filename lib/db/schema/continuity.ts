import { boolean, index, jsonb, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";

import { noteStatusEnum, noteTypeEnum, notificationTypeEnum, taskStatusEnum } from "./enums";
import { meetings } from "./meetings";
import { users } from "./users";
import { workspaces } from "./workspaces";

/**
 * The manual continuity primitive -- a note or a decision, discriminated by
 * `type`. Works with zero AI; `isAiGenerated`/`status` exist for the later
 * AI-draft path (Technical Specification) but aren't written by anything yet.
 */
export const notes = pgTable(
  "notes",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    meetingId: text("meeting_id")
      .notNull()
      .references(() => meetings.id),
    workspaceId: text("workspace_id").references(() => workspaces.id), // denormalized from meetings.workspaceId, see ADR-11
    authorId: text("author_id")
      .notNull()
      .references(() => users.id),
    type: noteTypeEnum("type").notNull().default("note"),
    body: text("body").notNull(),
    isAiGenerated: boolean("is_ai_generated").notNull().default(false),
    status: noteStatusEnum("status").notNull().default("published"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("notes_meeting_id_idx").on(t.meetingId), index("notes_workspace_id_idx").on(t.workspaceId)]
);

/** An action item. Always belongs to a workspace; a meeting is optional. */
export const tasks = pgTable(
  "tasks",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    workspaceId: text("workspace_id")
      .notNull()
      .references(() => workspaces.id),
    meetingId: text("meeting_id").references(() => meetings.id),
    title: text("title").notNull(),
    description: text("description"),
    assigneeId: text("assignee_id").references(() => users.id),
    status: taskStatusEnum("status").notNull().default("open"),
    dueAt: timestamp("due_at", { withTimezone: true }),
    createdBy: text("created_by")
      .notNull()
      .references(() => users.id),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    completedAt: timestamp("completed_at", { withTimezone: true }),
  },
  (t) => [
    index("tasks_workspace_id_idx").on(t.workspaceId),
    index("tasks_assignee_id_idx").on(t.assigneeId),
    index("tasks_meeting_id_idx").on(t.meetingId),
  ]
);

/** The in-app notification feed. */
export const notifications = pgTable(
  "notifications",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id),
    type: notificationTypeEnum("type").notNull(),
    payload: jsonb("payload").$type<Record<string, unknown>>().notNull().default({}),
    readAt: timestamp("read_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("notifications_user_read_idx").on(t.userId, t.readAt)]
);

/**
 * In-meeting / post-call chat, scoped to one meeting -- this is continuity
 * (brief §A/F), not the deferred persistent-workspace-discussion feature.
 * A plain polled table, not Stream Chat -- no new realtime infrastructure
 * for what a handful of messages per meeting needs.
 */
export const messages = pgTable(
  "messages",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    meetingId: text("meeting_id")
      .notNull()
      .references(() => meetings.id),
    authorId: text("author_id").references(() => users.id), // null for a guest author
    authorName: text("author_name").notNull(), // snapshot, so a guest's name shows without a join
    body: text("body").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("messages_meeting_id_idx").on(t.meetingId)]
);

export type Note = typeof notes.$inferSelect;
export type NewNote = typeof notes.$inferInsert;
export type Task = typeof tasks.$inferSelect;
export type NewTask = typeof tasks.$inferInsert;
export type Notification = typeof notifications.$inferSelect;
export type NewNotification = typeof notifications.$inferInsert;
export type Message = typeof messages.$inferSelect;
export type NewMessage = typeof messages.$inferInsert;
