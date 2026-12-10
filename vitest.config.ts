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
    // not a correctness issue.
    testTimeout: 20000,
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
