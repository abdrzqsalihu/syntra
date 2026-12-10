import "server-only";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";

import * as schema from "./schema";

const connectionString = process.env.DATABASE_URL;
if (!connectionString) throw new Error("DATABASE_URL is not configured");

// Reuse the connection across hot reloads in development; a fresh module
// instance per edit would otherwise open a new pool each time.
const globalForDb = globalThis as unknown as { __syntraDbClient?: postgres.Sql };

const client =
  globalForDb.__syntraDbClient ??
  postgres(connectionString, {
    max: process.env.NODE_ENV === "production" ? 10 : 1,
    // Neon's app-runtime DATABASE_URL is the pooled (PgBouncer transaction-mode)
    // endpoint; protocol-level prepared statements don't survive across that
    // pooler's connection handoffs, so this driver has to issue plain queries.
    // Harmless against a plain, unpooled Postgres too (local dev).
    prepare: false,
  });

if (process.env.NODE_ENV !== "production") globalForDb.__syntraDbClient = client;

export const db = drizzle(client, { schema });
export type Database = typeof db;
