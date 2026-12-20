import { index, jsonb, pgTable, primaryKey, text, timestamp, uuid } from "drizzle-orm/pg-core";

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
  },
  (t) => [primaryKey({ columns: [t.source, t.id] })]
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
