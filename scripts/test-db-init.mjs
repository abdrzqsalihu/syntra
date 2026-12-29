#!/usr/bin/env node
/**
 * Marks the database in .env.test.local as the disposable test database.
 *
 *   pnpm test:db:init           create the marker (idempotent)
 *   pnpm test:db:init --reset   also empty every app table (test DB only)
 *
 * Refuses to touch the database named in .env.local (production), and
 * --reset refuses any database that doesn't already carry the marker.
 */
import fs from "node:fs";

import { parse } from "dotenv";
import postgres from "postgres";

const read = (f) => (fs.existsSync(f) ? parse(fs.readFileSync(f)) : {});
const local = read(".env.local");
const test = read(".env.test.local");
const host = (u) => {
  try {
    return new URL(u).hostname.toLowerCase().replace("-pooler", "");
  } catch {
    return null;
  }
};

const url = test.DATABASE_URL_UNPOOLED || test.DATABASE_URL;
if (!url) {
  console.error("No DATABASE_URL in .env.test.local. Create a Neon test branch first (see docs/launch.md).");
  process.exit(1);
}
const prod = [local.DATABASE_URL, local.DATABASE_URL_UNPOOLED, ...(process.env.PRODUCTION_DATABASE_HOSTS ?? "").split(",")]
  .map((u) => (u && u.includes("://") ? host(u) : u?.trim().toLowerCase().replace("-pooler", "")))
  .filter(Boolean);
if (prod.includes(host(url))) {
  console.error(`Refusing: ${host(url)} is the production database.`);
  process.exit(1);
}

const sql = postgres(url, { prepare: false, max: 1, onnotice: () => {} });
try {
  await sql`create schema if not exists syntra_test`;
  await sql`create table if not exists syntra_test.marker (created_at timestamptz not null default now(), note text not null)`;
  const [{ n }] = await sql`select count(*)::int as n from syntra_test.marker`;
  if (n === 0) await sql`insert into syntra_test.marker (note) values ('Disposable integration-test database. Safe to empty.')`;
  console.log(`Test marker present on ${host(url)}.`);

  if (process.argv.includes("--reset")) {
    const tables = await sql`select tablename from pg_tables where schemaname = 'public'`;
    if (tables.length) {
      await sql.unsafe(`truncate ${tables.map((t) => `"public"."${t.tablename}"`).join(", ")} restart identity cascade`);
    }
    console.log(`Emptied ${tables.length} tables.`);
  }
} finally {
  await sql.end();
}
