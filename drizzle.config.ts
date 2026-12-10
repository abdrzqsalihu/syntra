import { config } from "dotenv";
import { defineConfig } from "drizzle-kit";

config({ path: ".env.local" });

// Migrations run DDL and Drizzle Kit's own migration-tracking queries, which
// are unreliable over Neon's pooled (PgBouncer transaction-mode) endpoint --
// use the direct connection Neon provides for exactly this, falling back to
// DATABASE_URL for a plain (non-Neon) Postgres that has no unpooled variant.
const connectionString = process.env.DATABASE_URL_UNPOOLED ?? process.env.DATABASE_URL;
if (!connectionString) throw new Error("DATABASE_URL is not configured");

export default defineConfig({
  schema: "./lib/db/schema/index.ts",
  out: "./lib/db/migrations",
  dialect: "postgresql",
  dbCredentials: { url: connectionString },
  strict: true,
  verbose: true,
});
