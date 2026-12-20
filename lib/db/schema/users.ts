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
});

export type User = typeof users.$inferSelect;
export type NewUser = typeof users.$inferInsert;
