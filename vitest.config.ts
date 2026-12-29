import { config, parse } from "dotenv";
import fs from "fs";
import path from "path";
import { defineConfig } from "vitest/config";

import { assertSafeTestDatabase, productionHosts } from "./lib/test/db-target";

// Integration tests write real rows, so they run against the Neon "test"
// branch in .env.test.local, never the production database in .env.local.
// .env.test.local is loaded first so its DATABASE_URL wins; .env.local then
// fills in everything else. Without a test database, integration files are
// skipped rather than falling back to production.
const readEnv = (file: string) => (fs.existsSync(file) ? parse(fs.readFileSync(file)) : {});
const localEnv = readEnv(".env.local");
const testEnv = readEnv(".env.test.local");
const prodHosts = productionHosts([localEnv.DATABASE_URL, localEnv.DATABASE_URL_UNPOOLED], process.env.PRODUCTION_DATABASE_HOSTS);

config({ path: ".env.test.local", quiet: true });
config({ path: ".env.local", quiet: true });

const testDbUrl = testEnv.DATABASE_URL ?? process.env.TEST_DATABASE_URL;
const integration = Boolean(testDbUrl);
if (integration) {
  assertSafeTestDatabase(testDbUrl, prodHosts); // throws: the whole run stops
  process.env.DATABASE_URL = testDbUrl;
  process.env.DATABASE_URL_UNPOOLED = testEnv.DATABASE_URL_UNPOOLED ?? testDbUrl;
} else {
  process.env.DATABASE_URL = "postgres://no-test-database.invalid/none";
  process.env.DATABASE_URL_UNPOOLED = process.env.DATABASE_URL;
  console.warn("[vitest] No test database (.env.test.local): skipping *.integration.test.ts. See docs/launch.md.");
}
process.env.SYNTRA_TEST_DB = integration ? "ready" : "none";
process.env.SYNTRA_PRODUCTION_DB_HOSTS = prodHosts.join(",");

export default defineConfig({
  test: {
    environment: "node",
    include: ["**/*.test.ts"],
    exclude: ["node_modules/**", ".next/**", ...(integration ? [] : ["**/*.integration.test.ts"])],
    setupFiles: ["./lib/test/setup.ts"],
    globalSetup: ["./lib/test/global-setup.ts"],
    // The default 5s is tight for integration tests against a remote
    // database (e.g. Neon) rather than a local one -- real network latency,
    // not a correctness issue. hookTimeout matches it for the same reason:
    // beforeAll/afterAll do real inserts/deletes too, and several
    // integration files' hooks can run concurrently against the same Neon
    // branch, competing for its connection limit and any cold-start delay.
    testTimeout: 20000,
    hookTimeout: 20000,
    // Each integration test file opens its own connection to the same
    // remote Neon dev branch. Running files in parallel (vitest's default)
    // started producing real timeouts -- not assertion failures, every
    // failure was a timeout -- once the suite grew past ~8 files, from
    // connection-limit/cold-start contention, not from any actual
    // correctness problem. Sequential files trade wall-clock time for
    // reliability, which is the right trade for a DB-backed suite this size.
    fileParallelism: false,
  },
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./"),
      // Next's bundler treats `server-only` as a no-op outside client
      // bundles; vitest has no such special case, so it's shimmed here.
      "server-only": path.resolve(__dirname, "./lib/test/server-only-shim.ts"),
    },
  },
});
