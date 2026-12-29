import fs from "fs";

import { parse } from "dotenv";
import { defineConfig } from "drizzle-kit";

import { assertSafeTestDatabase, productionHosts } from "./lib/test/db-target";

// `pnpm db:migrate:test`: applies migrations to the Neon "test" branch in
// .env.test.local. Refuses to run if that URL is the production database.
const read = (f: string) => (fs.existsSync(f) ? parse(fs.readFileSync(f)) : {});
const local = read(".env.local");
const test = read(".env.test.local");
const url = test.DATABASE_URL_UNPOOLED ?? test.DATABASE_URL;
assertSafeTestDatabase(url, productionHosts([local.DATABASE_URL, local.DATABASE_URL_UNPOOLED], process.env.PRODUCTION_DATABASE_HOSTS));

export default defineConfig({
  schema: "./lib/db/schema/index.ts",
  out: "./lib/db/migrations",
  dialect: "postgresql",
  dbCredentials: { url: url! },
  strict: true,
  verbose: true,
});
