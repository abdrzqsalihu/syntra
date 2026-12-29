import { eq } from "drizzle-orm";
import { afterAll, describe, expect, it } from "vitest";

import { db } from "@/lib/db/client";
import { scheduledJobs } from "@/lib/db/schema";

import { runGroup } from "./jobs";

/**
 * The scheduler contract (test database only): overlapping calls to one
 * group never run it twice at once, every run's outcome is recorded, a
 * crashed run's lease expires, and a spent time budget defers the remaining
 * steps instead of overrunning the scheduler's timeout.
 */

afterAll(async () => {
  await db.delete(scheduledJobs).where(eq(scheduledJobs.job, "hourly"));
});

describe("scheduled job groups", () => {
  it("two overlapping calls: one runs, the other is skipped", async () => {
    const [a, b] = await Promise.all([runGroup("hourly"), runGroup("hourly")]);
    const skipped = [a, b].filter((r) => r.skipped === "already_running");
    expect(skipped).toHaveLength(1);
    const ran = [a, b].find((r) => !r.skipped)!;
    expect(ran.errors).toEqual([]);
    expect(Object.keys(ran.results)).toEqual(expect.arrayContaining(["trialsEnding", "billingReconcile", "prepaidReminders", "prepaidExpiry", "rateLimitSweep"]));

    const [row] = await db.select().from(scheduledJobs).where(eq(scheduledJobs.job, "hourly"));
    expect(row.lockedUntil).toBeNull();
    expect(row.lastOk).toBe(1);
    expect(row.lastFinishedAt).not.toBeNull();
  });

  it("a lease left by a killed run expires, so the next call runs", async () => {
    await db.update(scheduledJobs).set({ lockedUntil: new Date(Date.now() + 60_000) }).where(eq(scheduledJobs.job, "hourly"));
    expect((await runGroup("hourly")).skipped).toBe("already_running");
    await db.update(scheduledJobs).set({ lockedUntil: new Date(Date.now() - 1000) }).where(eq(scheduledJobs.job, "hourly"));
    expect((await runGroup("hourly")).skipped).toBeUndefined();
  });

  it("a spent time budget defers the remaining steps to the next run", async () => {
    const r = await runGroup("hourly", -1);
    expect(r.deferred).toEqual(["trialsEnding", "billingReconcile", "prepaidReminders", "prepaidExpiry", "rateLimitSweep"]);
    const [row] = await db.select().from(scheduledJobs).where(eq(scheduledJobs.job, "hourly"));
    expect((row.lastResult as { deferred: string[] }).deferred).toHaveLength(5);
  });
});
