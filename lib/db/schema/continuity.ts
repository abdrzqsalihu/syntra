import { boolean, index, integer, jsonb, pgTable, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";

import { emailDeliveryStatusEnum, noteStatusEnum, noteTypeEnum, notificationTypeEnum, taskStatusEnum } from "./enums";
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

/** An action item: in a workspace, or personal (workspaceId null, on the creator's personal meeting). */
export const tasks = pgTable(
  "tasks",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    // Null for a personal task (a task on a personal meeting, owned by its creator).
    workspaceId: text("workspace_id").references(() => workspaces.id),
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
    // Set only by system-generated notifications (reminders, missed-meeting,
    // recording-ready) that need to be safe against being delivered twice --
    // e.g. "reminder:{meetingId}:{scheduledAtISO}:{userId}". Null (and
    // therefore not unique-constrained against each other) for ordinary
    // user-triggered notifications, which have no such replay risk.
    dedupeKey: text("dedupe_key"),
  },
  (t) => [
    index("notifications_user_read_idx").on(t.userId, t.readAt),
    uniqueIndex("notifications_dedupe_key_idx").on(t.dedupeKey),
  ]
);

/**
 * Transactional email delivery record -- written *before* calling Resend, so
 * a crash or process restart mid-send still leaves a row to retry from.
 * `dedupeKey` (e.g. "reminder:{meetingId}:{scheduledAtISO}") is claimed with
 * an atomic insert-or-conflict before any provider call is made, so the same
 * logical email is never sent twice even across concurrent cron runs.
 * `status: "sent"` means Resend *accepted* the request -- not confirmed
 * inbox delivery, which would need Resend's own delivery webhooks (not
 * wired up here).
 */
export const emailLog = pgTable(
  "email_log",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    dedupeKey: text("dedupe_key").notNull(),
    toEmail: text("to_email").notNull(),
    type: text("type").notNull(),
    payload: jsonb("payload").$type<Record<string, unknown>>().notNull().default({}),
    status: emailDeliveryStatusEnum("status").notNull().default("pending"),
    attempts: integer("attempts").notNull().default(0),
    lastError: text("last_error"),
    providerMessageId: text("provider_message_id"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("email_log_dedupe_key_idx").on(t.dedupeKey),
    index("email_log_status_idx").on(t.status, t.updatedAt),
  ]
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
export type EmailLogEntry = typeof emailLog.$inferSelect;
export type NewEmailLogEntry = typeof emailLog.$inferInsert;
export type Message = typeof messages.$inferSelect;
export type NewMessage = typeof messages.$inferInsert;
