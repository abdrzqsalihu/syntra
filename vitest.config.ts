import { config } from "dotenv";
import path from "path";
import { defineConfig } from "vitest/config";

config({ path: ".env.local" });

export default defineConfig({
  test: {
    environment: "node",
    include: ["**/*.test.ts"],
    exclude: ["node_modules/**", ".next/**"],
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
