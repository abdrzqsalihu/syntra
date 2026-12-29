import { index, integer, jsonb, pgTable, primaryKey, text, timestamp, uuid } from "drizzle-orm/pg-core";

import { webhookSourceEnum } from "./enums";
import { users } from "./users";
import { workspaces } from "./workspaces";

/**
 * Webhook idempotency (Technical Specification, Events and webhooks section).
 * Keyed by (source, id) rather than id alone -- the Technical Specification
 * only anticipated Stream's X-Webhook-Id here; Clerk's Svix-issued ids need
 * the same dedup, and the two id spaces are not guaranteed disjoint, so a
 * source discriminator is a small, justified addition over the original spec.
 */
export const processedWebhookEvents = pgTable(
  "processed_webhook_events",
  {
    source: webhookSourceEnum("source").notNull(),
    id: text("id").notNull(),
    eventType: text("event_type").notNull(),
    receivedAt: timestamp("received_at", { withTimezone: true }).notNull().defaultNow(),
    processedAt: timestamp("processed_at", { withTimezone: true }),
    // The inbox half: a delivery is claimed (claimedAt) before handling and
    // only marked processed once handling succeeded. A failure keeps the
    // payload and lastError so a redelivery, or the scheduled retry
    // (lib/webhook-inbox.ts), runs it again instead of losing it.
    payload: jsonb("payload").$type<Record<string, unknown>>(),
    attempts: integer("attempts").notNull().default(0),
    lastError: text("last_error"),
    claimedAt: timestamp("claimed_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.source, t.id] }),
    index("processed_webhook_events_pending_idx").on(t.processedAt, t.claimedAt),
  ]
);

/**
 * Fixed-window rate-limit counters (lib/rate-limit.ts). In Postgres so every
 * serverless instance shares one count; expired rows are swept by the
 * scheduled job.
 */
export const rateLimits = pgTable(
  "rate_limits",
  {
    key: text("key").primaryKey(),
    count: integer("count").notNull().default(0),
    resetAt: timestamp("reset_at", { withTimezone: true }).notNull(),
  },
  (t) => [index("rate_limits_reset_at_idx").on(t.resetAt)]
);

/**
 * Append-only record of admin-level actions. Written by the data-access
 * layer itself on every admin mutation, not by each call site -- see
 * lib/workspace-access.ts.
 */
export const auditLog = pgTable(
  "audit_log",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    workspaceId: text("workspace_id").references(() => workspaces.id),
    actorId: text("actor_id").references(() => users.id),
    action: text("action").notNull(),
    targetType: text("target_type").notNull(),
    targetId: text("target_id").notNull(),
    metadata: jsonb("metadata").$type<Record<string, unknown>>().notNull().default({}),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("audit_log_workspace_created_idx").on(t.workspaceId, t.createdAt)]
);

export type ProcessedWebhookEvent = typeof processedWebhookEvents.$inferSelect;
export type NewProcessedWebhookEvent = typeof processedWebhookEvents.$inferInsert;
export type AuditLogEntry = typeof auditLog.$inferSelect;
export type NewAuditLogEntry = typeof auditLog.$inferInsert;

/**
 * One row per scheduled job group (lib/cron/jobs.ts): a lease, so two
 * schedulers or an overlapping run never execute the same group at once,
 * and the outcome of the last run, which the admin health page shows.
 * lockedUntil expires on its own, so a run killed mid-way never wedges the job.
 */
export const scheduledJobs = pgTable("scheduled_jobs", {
  job: text("job").primaryKey(),
  lockedUntil: timestamp("locked_until", { withTimezone: true }),
  lastStartedAt: timestamp("last_started_at", { withTimezone: true }),
  lastFinishedAt: timestamp("last_finished_at", { withTimezone: true }),
  lastOk: integer("last_ok"),
  lastResult: jsonb("last_result").$type<Record<string, unknown>>(),
  lastError: text("last_error"),
  runs: integer("runs").notNull().default(0),
});
