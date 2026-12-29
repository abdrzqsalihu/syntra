"use server";

import { clerkClient } from "@clerk/nextjs/server";
import { and, count, desc, eq, gte, ilike, isNotNull, isNull, or, sql } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { z } from "zod";

import { restoreWorkspace } from "@/lib/account-lifecycle";
import { bachsConfigured, bachsEnvironment, checkoutConfigured } from "@/lib/billing/bachs";
import { userPlan, workspacePlan } from "@/lib/billing/entitlements";
import { endTrial, grantTrialDays } from "@/lib/billing/trial";
import { recordAdminAction, requirePlatformAdmin } from "@/lib/admin";
import { db } from "@/lib/db";
import {
  adminActions,
  emailLog,
  meetings,
  processedWebhookEvents,
  recordings,
  scheduledJobs,
  subscriptions,
  users,
  workspaceMembers,
  workspaces,
} from "@/lib/db/schema";
import { reportError } from "@/lib/monitoring";
import { MAX_WEBHOOK_ATTEMPTS } from "@/lib/webhook-inbox";

/**
 * Platform admin actions. Each one re-checks the ADMIN_USER_IDS allowlist
 * (requirePlatformAdmin) and records itself in admin_actions. None of them
 * select note bodies, chat messages or recording links.
 */

type Done = { ok: true } | { ok: false; message: string };
const DAY = 86_400_000;

export async function adminOverview() {
  await requirePlatformAdmin();
  const since = new Date(Date.now() - 30 * DAY);
  const [[u], [w], [m30], [rec30], [subs], [pastDue], [hooks], [mails]] = await Promise.all([
    db.select({ n: count() }).from(users).where(isNull(users.deletedAt)),
    db.select({ n: count() }).from(workspaces).where(isNull(workspaces.deletedAt)),
    db.select({ n: count() }).from(meetings).where(gte(meetings.createdAt, since)),
    db.select({ s: sql<number>`COALESCE(SUM(${recordings.durationS}), 0)::int` }).from(recordings).where(gte(recordings.createdAt, since)),
    db.select({ n: count() }).from(subscriptions).where(or(eq(subscriptions.status, "active"), eq(subscriptions.status, "trialing"))),
    db.select({ n: count() }).from(subscriptions).where(eq(subscriptions.status, "past_due")),
    db
      .select({ n: count() })
      .from(processedWebhookEvents)
      .where(and(isNull(processedWebhookEvents.processedAt), isNotNull(processedWebhookEvents.lastError))),
    db.select({ n: count() }).from(emailLog).where(eq(emailLog.status, "failed")),
  ]);
  const [trials] = await db.select({ n: count() }).from(users).where(and(isNull(users.deletedAt), gte(users.trialEndsAt, new Date())));
  let database = "reachable";
  try {
    await db.execute(sql`select 1`);
  } catch {
    database = "unreachable";
  }
  return {
    users: u.n,
    workspaces: w.n,
    meetings30d: m30.n,
    recordingHours30d: Math.round((Number(rec30.s) / 3600) * 10) / 10,
    activeSubscriptions: subs.n,
    pastDue: pastDue.n,
    activeTrials: trials.n,
    failedWebhooks: hooks.n,
    failedEmails: mails.n,
    health: {
      database,
      stream: !!(process.env.NEXT_PUBLIC_STREAM_API_KEY && process.env.STREAM_SECRET_KEY),
      email: !!process.env.RESEND_API_KEY,
      billing: bachsConfigured(),
      billingUsd: checkoutConfigured("USD"),
      billingEnv: bachsConfigured() ? bachsEnvironment() : null,
      clerkWebhook: !!process.env.CLERK_WEBHOOK_SIGNING_SECRET,
      cron: !!process.env.CRON_SECRET,
      push: !!(process.env.VAPID_PRIVATE_KEY && process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY),
      calendar: !!process.env.CALENDAR_TOKEN_KEY && !!(process.env.GOOGLE_CLIENT_ID || process.env.MICROSOFT_CLIENT_ID),
      monitoring: !!process.env.SENTRY_DSN,
      trialsFrom: process.env.TRIAL_ELIGIBLE_FROM ?? null,
    },
  };
}

export async function adminSearchUsers(query: string) {
  await requirePlatformAdmin();
  const q = query.trim().slice(0, 100);
  const rows = await db
    .select({
      id: users.id,
      name: users.name,
      email: users.email,
      createdAt: users.createdAt,
      trialEndsAt: users.trialEndsAt,
      suspendedAt: users.suspendedAt,
      deletedAt: users.deletedAt,
    })
    .from(users)
    .where(q ? or(ilike(users.email, `%${q}%`), ilike(users.name, `%${q}%`), eq(users.id, q)) : undefined)
    .orderBy(desc(users.createdAt))
    .limit(50);
  return Promise.all(rows.map(async (r) => ({ ...r, plan: (await userPlan(r.id)).plan })));
}

export async function adminUserDetail(userId: string) {
  await requirePlatformAdmin();
  const [u] = await db.select().from(users).where(eq(users.id, userId));
  if (!u) return null;
  const memberships = await db
    .select({ workspaceId: workspaces.id, name: workspaces.name, role: workspaceMembers.role, deletedAt: workspaces.deletedAt })
    .from(workspaceMembers)
    .innerJoin(workspaces, eq(workspaces.id, workspaceMembers.workspaceId))
    .where(eq(workspaceMembers.userId, userId));
  const subs = await db.select().from(subscriptions).where(and(eq(subscriptions.ownerType, "user"), eq(subscriptions.ownerId, userId)));
  const [{ n: meetingCount }] = await db.select({ n: count() }).from(meetings).where(eq(meetings.createdBy, userId));
  const plan = await userPlan(userId);
  return {
    id: u.id,
    name: u.name,
    email: u.email,
    createdAt: u.createdAt,
    trialStartedAt: u.trialStartedAt,
    trialEndsAt: u.trialEndsAt,
    suspendedAt: u.suspendedAt,
    deletedAt: u.deletedAt,
    plan: plan.plan,
    memberships,
    subscriptions: subs.map((s) => ({ id: s.id, plan: s.plan, status: s.status, interval: s.interval, currentPeriodEnd: s.currentPeriodEnd, pastDueSince: s.pastDueSince })),
    meetingCount,
  };
}

const userIdInput = z.string().min(1).max(100);

/** Blocks sign-in (Clerk ban, which also ends their sessions) and marks the account suspended. */
export async function adminSetUserSuspended(userId: string, suspended: boolean, reason: string): Promise<Done> {
  const adminId = await requirePlatformAdmin();
  const id = userIdInput.parse(userId);
  if (id === adminId) return { ok: false, message: "You can't suspend yourself." };
  try {
    const clerk = await clerkClient();
    if (suspended) await clerk.users.banUser(id);
    else await clerk.users.unbanUser(id);
    await db.update(users).set({ suspendedAt: suspended ? new Date() : null }).where(eq(users.id, id));
    await recordAdminAction(adminId, suspended ? "user.suspend" : "user.unsuspend", "user", id, { reason: reason.slice(0, 500) });
    revalidatePath("/admin/users");
    return { ok: true };
  } catch (e) {
    console.error("admin suspend failed", e);
    return { ok: false, message: "Clerk refused the change. Check the user still exists." };
  }
}

export async function adminGrantTrial(userId: string, days: number): Promise<Done> {
  const adminId = await requirePlatformAdmin();
  const id = userIdInput.parse(userId);
  const d = z.number().int().min(1).max(90).parse(days);
  const endsAt = await grantTrialDays(id, d);
  await recordAdminAction(adminId, "trial.grant", "user", id, { days: d, endsAt: endsAt.toISOString() });
  revalidatePath("/admin/users");
  return { ok: true };
}

export async function adminEndTrial(userId: string): Promise<Done> {
  const adminId = await requirePlatformAdmin();
  const id = userIdInput.parse(userId);
  await endTrial(id);
  await recordAdminAction(adminId, "trial.end", "user", id);
  revalidatePath("/admin/users");
  return { ok: true };
}

export async function adminListWorkspaces(query: string) {
  await requirePlatformAdmin();
  const q = query.trim().slice(0, 100);
  const rows = await db
    .select({
      id: workspaces.id,
      name: workspaces.name,
      createdAt: workspaces.createdAt,
      deletedAt: workspaces.deletedAt,
      suspendedAt: workspaces.suspendedAt,
      members: sql<number>`(SELECT count(*) FROM workspace_members wm WHERE wm.workspace_id = ${workspaces.id})::int`,
      meetings: sql<number>`(SELECT count(*) FROM meetings m WHERE m.workspace_id = ${workspaces.id})::int`,
    })
    .from(workspaces)
    .where(q ? or(ilike(workspaces.name, `%${q}%`), eq(workspaces.id, q)) : undefined)
    .orderBy(desc(workspaces.createdAt))
    .limit(50);
  return Promise.all(rows.map(async (r) => ({ ...r, plan: (await workspacePlan(r.id)).plan })));
}

export async function adminSetWorkspaceSuspended(workspaceId: string, suspended: boolean, reason: string): Promise<Done> {
  const adminId = await requirePlatformAdmin();
  const id = userIdInput.parse(workspaceId);
  await db.update(workspaces).set({ suspendedAt: suspended ? new Date() : null }).where(eq(workspaces.id, id));
  await recordAdminAction(adminId, suspended ? "workspace.suspend" : "workspace.unsuspend", "workspace", id, { reason: reason.slice(0, 500) });
  revalidatePath("/admin/workspaces");
  return { ok: true };
}

export async function adminRestoreWorkspace(workspaceId: string): Promise<Done> {
  const adminId = await requirePlatformAdmin();
  const id = userIdInput.parse(workspaceId);
  if (!(await restoreWorkspace(id))) return { ok: false, message: "Not restorable (not deleted, or past the 30-day window)." };
  await recordAdminAction(adminId, "workspace.restore", "workspace", id);
  revalidatePath("/admin/workspaces");
  return { ok: true };
}

export async function adminBilling() {
  await requirePlatformAdmin();
  return db
    .select({
      id: subscriptions.id,
      ownerType: subscriptions.ownerType,
      ownerId: subscriptions.ownerId,
      plan: subscriptions.plan,
      interval: subscriptions.interval,
      status: subscriptions.status,
      seats: subscriptions.seats,
      currentPeriodEnd: subscriptions.currentPeriodEnd,
      cancelAtPeriodEnd: subscriptions.cancelAtPeriodEnd,
      pastDueSince: subscriptions.pastDueSince,
      updatedAt: subscriptions.updatedAt,
    })
    .from(subscriptions)
    .orderBy(sql`CASE ${subscriptions.status} WHEN 'past_due' THEN 0 ELSE 1 END`, desc(subscriptions.updatedAt))
    .limit(200);
}

export async function adminFailures() {
  await requirePlatformAdmin();
  const hooks = await db
    .select({
      source: processedWebhookEvents.source,
      id: processedWebhookEvents.id,
      eventType: processedWebhookEvents.eventType,
      attempts: processedWebhookEvents.attempts,
      lastError: processedWebhookEvents.lastError,
      receivedAt: processedWebhookEvents.receivedAt,
    })
    .from(processedWebhookEvents)
    .where(and(isNull(processedWebhookEvents.processedAt), isNotNull(processedWebhookEvents.lastError)))
    .orderBy(desc(processedWebhookEvents.receivedAt))
    .limit(100);
  const emails = await db
    .select({ id: emailLog.id, type: emailLog.type, toEmail: emailLog.toEmail, attempts: emailLog.attempts, lastError: emailLog.lastError, updatedAt: emailLog.updatedAt })
    .from(emailLog)
    .where(eq(emailLog.status, "failed"))
    .orderBy(desc(emailLog.updatedAt))
    .limit(100);
  return { hooks: hooks.map((h) => ({ ...h, exhausted: h.attempts >= MAX_WEBHOOK_ATTEMPTS })), emails };
}

/** Makes a failed webhook event eligible for the next scheduled retry (attempts reset). */
export async function adminRetryWebhook(source: "stream" | "clerk" | "paddle" | "bachs", id: string): Promise<Done> {
  const adminId = await requirePlatformAdmin();
  await db
    .update(processedWebhookEvents)
    .set({ attempts: 0, claimedAt: new Date(0) })
    .where(and(eq(processedWebhookEvents.source, source), eq(processedWebhookEvents.id, id), isNull(processedWebhookEvents.processedAt)));
  await recordAdminAction(adminId, "webhook.retry", "webhook", `${source}:${id}`);
  revalidatePath("/admin");
  return { ok: true };
}

/** Makes a failed email eligible for the next scheduled retry. */
export async function adminRetryEmail(id: string): Promise<Done> {
  const adminId = await requirePlatformAdmin();
  await db.update(emailLog).set({ attempts: 0, updatedAt: new Date(0) }).where(and(eq(emailLog.id, id), eq(emailLog.status, "failed")));
  await recordAdminAction(adminId, "email.retry", "email", id);
  revalidatePath("/admin");
  return { ok: true };
}

export async function adminAuditHistory() {
  await requirePlatformAdmin();
  return db.select().from(adminActions).orderBy(desc(adminActions.createdAt)).limit(200);
}

/** Last run of each scheduled job group (lease + outcome rows written by lib/cron/jobs.ts). */
export async function adminScheduledJobs() {
  await requirePlatformAdmin();
  const rows = await db.select().from(scheduledJobs);
  const expected: Record<string, number> = { frequent: 15 * 60_000, hourly: 2 * 60 * 60_000, daily: 26 * 60 * 60_000 };
  return ["frequent", "hourly", "daily"].map((job) => {
    const r = rows.find((x) => x.job === job);
    const finished = r?.lastFinishedAt ?? null;
    const late = !finished || Date.now() - finished.getTime() > expected[job];
    return {
      job,
      lastFinishedAt: finished,
      ok: r?.lastOk === 1,
      lastError: r?.lastError ?? null,
      deferred: ((r?.lastResult as { deferred?: string[] } | null)?.deferred ?? []).join(", "),
      runs: r?.runs ?? 0,
      late,
    };
  });
}

/** Sends one controlled error through lib/monitoring.ts, to confirm logs (and Sentry, if SENTRY_DSN is set) receive it. */
export async function adminSendTestError(): Promise<Done> {
  const adminId = await requirePlatformAdmin();
  await reportError(new Error("Syntra monitoring test (sent from /admin; safe to ignore)"), { source: "server", routePath: "/admin", extra: { test: true } });
  await recordAdminAction(adminId, "monitoring.test", "monitoring", "test-error");
  return { ok: true };
}
