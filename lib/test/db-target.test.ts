import { describe, expect, it } from "vitest";

import { assertSafeTestDatabase, dbHost, productionHosts, UnsafeTestDatabaseError } from "./db-target";

const PROD = "postgres://u:p@ep-prod-123-pooler.c-8.us-east-2.aws.neon.tech/neondb?sslmode=require";
const PROD_DIRECT = "postgres://u:p@ep-prod-123.c-8.us-east-2.aws.neon.tech/neondb?sslmode=require";
const TEST = "postgres://u:p@ep-test-456.c-8.us-east-2.aws.neon.tech/neondb?sslmode=require";

describe("test database guard", () => {
  it("treats a branch's pooled and direct URLs as the same database", () => {
    expect(dbHost(PROD)).toBe(dbHost(PROD_DIRECT));
  });

  it("refuses the production database, pooled or direct", () => {
    const prod = productionHosts([PROD]);
    expect(() => assertSafeTestDatabase(PROD, prod)).toThrow(UnsafeTestDatabaseError);
    expect(() => assertSafeTestDatabase(PROD_DIRECT, prod)).toThrow(/production/);
  });

  it("refuses hosts listed in PRODUCTION_DATABASE_HOSTS", () => {
    expect(() => assertSafeTestDatabase(TEST, productionHosts([], "ep-test-456.c-8.us-east-2.aws.neon.tech"))).toThrow(/production/);
  });

  it("refuses a missing or malformed URL instead of guessing", () => {
    expect(() => assertSafeTestDatabase(undefined, [])).toThrow(/No test database/);
    expect(() => assertSafeTestDatabase("not a url", [])).toThrow(/No test database/);
  });

  it("accepts a separate test branch", () => {
    expect(assertSafeTestDatabase(TEST, productionHosts([PROD, PROD_DIRECT]))).toBe("ep-test-456.c-8.us-east-2.aws.neon.tech");
  });

  it("this run is not using the production database", () => {
    const prod = (process.env.SYNTRA_PRODUCTION_DB_HOSTS ?? "").split(",").filter(Boolean);
    expect(prod.length).toBeGreaterThan(0);
    expect(prod).not.toContain(dbHost(process.env.DATABASE_URL));
  });
});
