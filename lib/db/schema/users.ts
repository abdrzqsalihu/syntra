import { jsonb, pgTable, text, timestamp } from "drizzle-orm/pg-core";

/**
 * Mirrors the Clerk user for fields the app needs to join against locally,
 * avoiding a Clerk API round-trip on every query. Clerk remains the identity
 * source of truth; this table is written from Clerk's `user.*` webhooks.
 */
export const users = pgTable("users", {
  id: text("id").primaryKey(), // Clerk user id
  name: text("name").notNull(),
  email: text("email").notNull().unique(),
  imageUrl: text("image_url"),
  // Notification channel toggles (Technical Specification, Notifications section).
  // A dedicated table was considered and rejected there as premature normalization.
  preferences: jsonb("preferences").$type<Record<string, unknown>>().notNull().default({}),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  // Seven-day full-feature trial (lib/billing/trial.ts). Null = never had one.
  trialStartedAt: timestamp("trial_started_at", { withTimezone: true }),
  trialEndsAt: timestamp("trial_ends_at", { withTimezone: true }),
  // Platform admin suspension (Clerk ban is the enforcement; this is the record).
  suspendedAt: timestamp("suspended_at", { withTimezone: true }),
  // Account deleted in Clerk: the row stays as an anonymised tombstone so
  // workspace history that references it keeps its shape (lib/account-lifecycle.ts).
  deletedAt: timestamp("deleted_at", { withTimezone: true }),
});

/**
 * One row per email that has ever received a trial, stored only as a hash.
 * Outlives the account, so deleting and re-creating it can't reset the trial.
 */
export const trialClaims = pgTable("trial_claims", {
  emailHash: text("email_hash").primaryKey(),
  claimedAt: timestamp("claimed_at", { withTimezone: true }).notNull().defaultNow(),
});

export type User = typeof users.$inferSelect;
export type NewUser = typeof users.$inferInsert;
