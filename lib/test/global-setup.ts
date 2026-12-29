/**
 * Runs once before the suite. When integration tests are enabled, confirms
 * the target database carries the test marker (created by
 * `pnpm test:db:init`, which refuses production). Production never has the
 * marker, so this holds even if the host check were somehow bypassed.
 */
import postgres from "postgres";

import { TEST_MARKER } from "./db-target";

export default async function globalSetup() {
  if (process.env.SYNTRA_TEST_DB !== "ready") return;
  const sql = postgres(process.env.DATABASE_URL!, { prepare: false, max: 1 });
  try {
    const [row] = await sql`select to_regclass(${`${TEST_MARKER.schema}.${TEST_MARKER.table}`}) as marker`;
    if (!row?.marker) {
      throw new Error("The test database has no syntra_test.marker table. Run `pnpm test:db:init` (it refuses production) and try again.");
    }
  } finally {
    await sql.end();
  }
}
