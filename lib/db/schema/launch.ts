import { boolean, index, integer, jsonb, pgTable, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";

import { meetings } from "./meetings";
import { users } from "./users";

/**
 * A paid plan held by a person (Pro) or a workspace (Team). Provider-neutral:
 * entitlements read plan/status/seats/period from here and never ask the
 * payment provider (lib/billing/entitlements.ts). Written only by the
 * provider's webhook (lib/billing/paddle-events.ts).
 */
export const subscriptions = pgTable(
  "subscriptions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    ownerType: text("owner_type").$type<"user" | "workspace">().notNull(),
    ownerId: text("owner_id").notNull(),
    plan: text("plan").$type<"pro" | "team">().notNull(),
    interval: text("interval").$type<"month" | "year">().notNull(),
    status: text("status").$type<"active" | "trialing" | "past_due" | "paused" | "canceled">().notNull(),
    seats: integer("seats").notNull().default(1),
    provider: text("provider").notNull().default("paddle"),
    providerSubscriptionId: text("provider_subscription_id").notNull(),
    providerCustomerId: text("provider_customer_id"),
    currentPeriodStart: timestamp("current_period_start", { withTimezone: true }),
    currentPeriodEnd: timestamp("current_period_end", { withTimezone: true }),
    cancelAtPeriodEnd: boolean("cancel_at_period_end").notNull().default(false),
    pastDueSince: timestamp("past_due_since", { withTimezone: true }),
    endedAt: timestamp("ended_at", { withTimezone: true }),
    // Provider event time of the last applied update, so an older event
    // delivered late can never overwrite a newer state.
    providerUpdatedAt: timestamp("provider_updated_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("subscriptions_provider_id_idx").on(t.providerSubscriptionId),
    index("subscriptions_owner_idx").on(t.ownerType, t.ownerId),
  ]
);

/** Billing history: one row per provider transaction (charge, renewal, refund). */
export const billingTransactions = pgTable(
  "billing_transactions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    ownerType: text("owner_type").$type<"user" | "workspace">().notNull(),
    ownerId: text("owner_id").notNull(),
    providerTransactionId: text("provider_transaction_id").notNull(),
    providerSubscriptionId: text("provider_subscription_id"),
    status: text("status").notNull(),
    // Minor units (cents) as the provider reports them.
    total: integer("total"),
    currency: text("currency"),
    invoiceNumber: text("invoice_number"),
    billedAt: timestamp("billed_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("billing_transactions_provider_id_idx").on(t.providerTransactionId),
    index("billing_transactions_owner_idx").on(t.ownerType, t.ownerId),
  ]
);

/**
 * One row per attempt to pay, written before Bachs is asked for a checkout.
 * The id is the reference and idempotency key sent to Bachs, which accepts
 * each only once. Never deleted: see lib/billing/attempts.ts for the states.
 */
export const checkoutAttempts = pgTable(
  "checkout_attempts",
  {
    id: uuid("id").primaryKey(),
    ownerType: text("owner_type").$type<"user" | "workspace">().notNull(),
    ownerId: text("owner_id").notNull(),
    requestedBy: text("requested_by").notNull(),
    kind: text("kind").$type<"subscription" | "prepaid" | "prepaid_seats">().notNull(),
    plan: text("plan").$type<"pro" | "team">().notNull(),
    interval: text("interval").$type<"month" | "year">().notNull(),
    seats: integer("seats").notNull(),
    currency: text("currency").$type<"USD" | "NGN">().notNull(),
    // Minor units, as priced here. Null for USD, which Bachs prices from its product.
    amount: integer("amount"),
    status: text("status").$type<"starting" | "open" | "cancelled" | "superseded" | "failed" | "expired" | "completed">().notNull().default("starting"),
    checkoutId: text("checkout_id"),
    // Only while open: anyone holding it can open the checkout.
    checkoutUrl: text("checkout_url"),
    lastError: text("last_error"),
    expiresAt: timestamp("expires_at", { withTimezone: true }),
    completedAt: timestamp("completed_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("checkout_attempts_checkout_id_idx").on(t.checkoutId), index("checkout_attempts_owner_idx").on(t.ownerType, t.ownerId, t.createdAt)]
);

/**
 * People invited to a scheduled meeting, by email. userId is filled when the
 * email belongs to a Syntra account (then they are admitted without
 * knocking). Guests keep using the waiting room.
 */
export const meetingInvitees = pgTable(
  "meeting_invitees",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    meetingId: text("meeting_id")
      .notNull()
      .references(() => meetings.id),
    email: text("email").notNull(),
    name: text("name"),
    userId: text("user_id").references(() => users.id),
    invitedBy: text("invited_by")
      .notNull()
      .references(() => users.id),
    removedAt: timestamp("removed_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("meeting_invitees_meeting_email_idx").on(t.meetingId, t.email), index("meeting_invitees_user_idx").on(t.userId)]
);

/**
 * A user's linked Google or Microsoft calendar. Tokens are encrypted at rest
 * (AES-256-GCM, lib/crypto-box.ts); the plaintext never leaves the server.
 */
export const calendarConnections = pgTable(
  "calendar_connections",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id),
    provider: text("provider").$type<"google" | "microsoft">().notNull(),
    accountEmail: text("account_email"),
    accessTokenEnc: text("access_token_enc").notNull(),
    refreshTokenEnc: text("refresh_token_enc"),
    expiresAt: timestamp("expires_at", { withTimezone: true }),
    scopes: text("scopes"),
    status: text("status").$type<"active" | "revoked" | "error">().notNull().default("active"),
    lastError: text("last_error"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("calendar_connections_user_provider_idx").on(t.userId, t.provider)]
);

/** The provider event created for a meeting, one per connection, so nothing is ever created twice. */
export const calendarEvents = pgTable(
  "calendar_events",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    meetingId: text("meeting_id")
      .notNull()
      .references(() => meetings.id),
    connectionId: uuid("connection_id")
      .notNull()
      .references(() => calendarConnections.id, { onDelete: "cascade" }),
    providerEventId: text("provider_event_id").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("calendar_events_meeting_connection_idx").on(t.meetingId, t.connectionId)]
);

/** A browser's Web Push subscription. Removed when the push service says it's gone (404/410). */
export const pushSubscriptions = pgTable(
  "push_subscriptions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id),
    endpoint: text("endpoint").notNull(),
    p256dh: text("p256dh").notNull(),
    auth: text("auth").notNull(),
    userAgent: text("user_agent"),
    failureCount: integer("failure_count").notNull().default(0),
    lastSuccessAt: timestamp("last_success_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("push_subscriptions_endpoint_idx").on(t.endpoint), index("push_subscriptions_user_idx").on(t.userId)]
);

/** Every platform-admin action, append-only. adminId is a Clerk id (no FK: admins needn't use the app). */
export const adminActions = pgTable(
  "admin_actions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    adminId: text("admin_id").notNull(),
    action: text("action").notNull(),
    targetType: text("target_type").notNull(),
    targetId: text("target_id").notNull(),
    metadata: jsonb("metadata").$type<Record<string, unknown>>().notNull().default({}),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("admin_actions_created_idx").on(t.createdAt)]
);

export type Subscription = typeof subscriptions.$inferSelect;
export type CheckoutAttempt = typeof checkoutAttempts.$inferSelect;
export type MeetingInvitee = typeof meetingInvitees.$inferSelect;
export type CalendarConnection = typeof calendarConnections.$inferSelect;
