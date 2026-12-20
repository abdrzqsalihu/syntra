import "server-only";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";

import * as schema from "./schema";

// Deliberately not validated eagerly: Next.js imports route modules (and
// therefore this one) during its build-time page-data-collection pass,
// without DATABASE_URL necessarily being available in that environment and
// without ever running a query -- throwing here would fail the build itself.
// postgres.js doesn't connect at construction time either way (verified);
// a genuinely missing URL only surfaces, clearly, when a query actually runs.
const connectionString = process.env.DATABASE_URL;

// Reuse the connection across hot reloads in development; a fresh module
// instance per edit would otherwise open a new pool each time.
const globalForDb = globalThis as unknown as { __syntraDbClient?: postgres.Sql };

const client =
  globalForDb.__syntraDbClient ??
  postgres(connectionString ?? "", {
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
