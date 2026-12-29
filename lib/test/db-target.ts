/**
 * Decides whether a database URL is safe for the integration suite.
 *
 * Integration tests insert and delete real rows, so they must never run
 * against production. The test database lives in `.env.test.local`
 * (the Neon "test" branch); production lives in `.env.local`. Neon gives
 * every branch its own endpoint host, so comparing hosts is reliable. The
 * "-pooler" suffix is ignored so the pooled and direct URLs of one branch
 * count as the same database.
 */

export function dbHost(url: string | undefined): string | null {
  if (!url) return null;
  try {
    return new URL(url).hostname.toLowerCase().replace("-pooler", "");
  } catch {
    return null;
  }
}

export function productionHosts(urls: (string | undefined)[], extra = ""): string[] {
  const listed = extra
    .split(",")
    .map((h) => h.trim().toLowerCase())
    .filter(Boolean);
  return [...new Set([...urls.map(dbHost).filter((h): h is string => !!h), ...listed.map((h) => h.replace("-pooler", ""))])];
}

export class UnsafeTestDatabaseError extends Error {}

/** Throws unless `testUrl` is set and points somewhere other than production. */
export function assertSafeTestDatabase(testUrl: string | undefined, prodHosts: string[]): string {
  const host = dbHost(testUrl);
  if (!host) throw new UnsafeTestDatabaseError("No test database configured: set DATABASE_URL in .env.test.local.");
  if (prodHosts.includes(host)) {
    throw new UnsafeTestDatabaseError(
      `Refusing to run integration tests: the test database (${host}) is the production database. Point .env.test.local at the Neon "test" branch.`
    );
  }
  return host;
}

/** Schema and table that mark a database as disposable; production never has them. */
export const TEST_MARKER = { schema: "syntra_test", table: "marker" } as const;
