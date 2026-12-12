import { config } from "dotenv";
import path from "path";
import { defineConfig } from "vitest/config";

config({ path: ".env.local" });

export default defineConfig({
  test: {
    environment: "node",
    include: ["**/*.test.ts"],
    exclude: ["node_modules/**", ".next/**"],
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
