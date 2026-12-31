import "server-only";
import { and, count, desc, eq, gte, inArray, isNull, ne, or, sql } from "drizzle-orm";

import { db } from "@/lib/db";
import type { Database } from "@/lib/db/client";
import { invitations, recordingUsage, subscriptions, users, workspaceMembers, workspaces, type Subscription } from "@/lib/db/schema";

import { effectiveRetentionDays, GRACE, PLANS, TRIAL, type PlanId, type PlanLimits } from "./plans";

/**
 * The one server-side answer to "what may this person or workspace do".
 * Provider-neutral: reads only Syntra's own tables (subscriptions, users'
 * trial columns). Every restricted operation calls one of the assert* and can*
 * functions below; hiding a button is never the enforcement.
 */

export type EffectivePlan = PlanId | "trial";
export type BillingOwner = { type: "user" | "workspace"; id: string };

export class EntitlementError extends Error {
  constructor(
    public readonly code: "participants" | "recording_hours" | "workspace_members" | "owned_workspaces" | "calendar" | "export",
    message: string,
    public readonly owner: BillingOwner
  ) {
    super(message);
    this.name = "EntitlementError";
  }
}

const DAY = 24 * 60 * 60 * 1000;

/** Does this subscription currently confer its plan? Includes the past-due grace and paid-through cancellations. */
export function subscriptionIsLive(s: Pick<Subscription, "status" | "currentPeriodEnd" | "pastDueSince"> & { provider?: string }, now = new Date()): boolean {
  // A prepaid (NGN) period is live until its end date, whatever its status says; nothing renews it.
  if (s.provider === "bachs_prepaid") return s.status !== "canceled" && !!s.currentPeriodEnd && s.currentPeriodEnd.getTime() > now.getTime();
  if (s.status === "active" || s.status === "trialing") return true;
  if (s.status === "past_due") return !s.pastDueSince || now.getTime() - s.pastDueSince.getTime() < GRACE.pastDueDays * DAY;
  if (s.status === "canceled") return !!s.currentPeriodEnd && s.currentPeriodEnd.getTime() > now.getTime();
  return false;
}

async function liveSubscription(owner: BillingOwner): Promise<Subscription | null> {
  const rows = await db
    .select()
    .from(subscriptions)
    .where(and(eq(subscriptions.ownerType, owner.type), eq(subscriptions.ownerId, owner.id)))
    .orderBy(subscriptions.cancelAtPeriodEnd, desc(subscriptions.updatedAt)); // one that renews before one that's ending
  return rows.find((s) => subscriptionIsLive(s)) ?? null;
}

export type UserPlan = {
  plan: "free" | "pro" | "trial";
  subscription: Subscription | null;
  trialEndsAt: Date | null;
  trialActive: boolean;
};

export async function userPlan(userId: string): Promise<UserPlan> {
  const [u] = await db.select({ trialEndsAt: users.trialEndsAt }).from(users).where(eq(users.id, userId));
  const sub = await liveSubscription({ type: "user", id: userId });
  const trialActive = !!u?.trialEndsAt && u.trialEndsAt.getTime() > Date.now();
  if (sub && sub.plan === "pro") return { plan: "pro", subscription: sub, trialEndsAt: u?.trialEndsAt ?? null, trialActive };
  return { plan: trialActive ? "trial" : "free", subscription: null, trialEndsAt: u?.trialEndsAt ?? null, trialActive };
}

export type WorkspacePlan = {
  plan: EffectivePlan;
  /** Who the plan comes from: the workspace's own Team subscription, or its owner. */
  source: "team" | "owner";
  ownerId: string;
  subscription: Subscription | null;
  seats: number | null;
  limits: PlanLimits;
};

function personalLimits(plan: UserPlan["plan"]): PlanLimits {
  if (plan === "trial") return { ...PLANS.pro.limits, recordingHoursPerMonth: TRIAL.recordingHours };
  return PLANS[plan].limits;
}

export async function workspacePlan(workspaceId: string): Promise<WorkspacePlan> {
  const [ws] = await db.select({ createdBy: workspaces.createdBy }).from(workspaces).where(eq(workspaces.id, workspaceId));
  const [owner] = await db
    .select({ userId: workspaceMembers.userId })
    .from(workspaceMembers)
    .where(and(eq(workspaceMembers.workspaceId, workspaceId), eq(workspaceMembers.role, "owner")));
  const ownerId = owner?.userId ?? ws?.createdBy ?? "";

  const sub = await liveSubscription({ type: "workspace", id: workspaceId });
  if (sub && sub.plan === "team") {
    const seats = Math.max(1, sub.seats);
    return {
      plan: "team",
      source: "team",
      ownerId,
      subscription: sub,
      seats,
      limits: { ...PLANS.team.limits, workspaceMembers: seats, recordingHoursPerMonth: PLANS.team.limits.recordingHoursPerMonth * seats },
    };
  }

  const op = ownerId ? await userPlan(ownerId) : ({ plan: "free" } as UserPlan);
  if (op.plan === "trial") {
    return {
      plan: "trial",
      source: "owner",
      ownerId,
      subscription: null,
      seats: null,
      limits: { ...PLANS.team.limits, workspaceMembers: TRIAL.workspaceMembers, recordingHoursPerMonth: TRIAL.recordingHours },
    };
  }
  return { plan: op.plan, source: "owner", ownerId, subscription: null, seats: null, limits: personalLimits(op.plan) };
}

/** The plan that governs one meeting: its workspace's, or the creator's for a personal meeting. */
export async function meetingPlan(meeting: { workspaceId: string | null; createdBy: string }): Promise<{ limits: PlanLimits; plan: EffectivePlan }> {
  if (meeting.workspaceId) {
    const wp = await workspacePlan(meeting.workspaceId);
    return { limits: wp.limits, plan: wp.plan };
  }
  const up = await userPlan(meeting.createdBy);
  return { limits: personalLimits(up.plan), plan: up.plan };
}

export async function limitsForUser(userId: string): Promise<{ plan: UserPlan; limits: PlanLimits }> {
  const plan = await userPlan(userId);
  return { plan, limits: personalLimits(plan.plan) };
}

// ——— usage ———

export function monthStart(now = new Date()): Date {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
}

/**
 * The recording allowance a meeting or person draws from. There is exactly
 * one per payer: a workspace with its own Team subscription has one, sized by
 * its paid seats; everything else (a person's own meetings, and any workspace
 * they own that isn't on Team) shares that person's. So creating, deleting or
 * switching workspaces changes nothing.
 */
export type RecordingPool = { owner: BillingOwner; allowanceSeconds: number; /** Usage counts from here. */ since: Date };

async function personalPool(userId: string): Promise<RecordingPool> {
  const up = await userPlan(userId);
  let since = monthStart();
  // The trial's hours are a total, so a trial that spans two months doesn't get them twice.
  if (up.plan === "trial" && up.trialEndsAt) since = new Date(Math.min(since.getTime(), up.trialEndsAt.getTime() - TRIAL.days * DAY));
  return { owner: { type: "user", id: userId }, allowanceSeconds: personalLimits(up.plan).recordingHoursPerMonth * 3600, since };
}

export async function recordingPool(meeting: { workspaceId: string | null; createdBy: string }): Promise<RecordingPool> {
  if (!meeting.workspaceId) return personalPool(meeting.createdBy);
  const wp = await workspacePlan(meeting.workspaceId);
  if (wp.source !== "team") return personalPool(wp.ownerId);
  return { owner: { type: "workspace", id: meeting.workspaceId }, allowanceSeconds: wp.limits.recordingHoursPerMonth * 3600, since: monthStart() };
}

/** The same pool, looked up by who owns it, at its current size: a workspace no longer on Team has none left. */
export async function poolOf(owner: BillingOwner): Promise<RecordingPool> {
  if (owner.type === "user") return personalPool(owner.id);
  const wp = await workspacePlan(owner.id);
  return { owner, allowanceSeconds: wp.source === "team" ? wp.limits.recordingHoursPerMonth * 3600 : 0, since: monthStart() };
}

const inPool = (pool: RecordingPool) =>
  and(eq(recordingUsage.ownerType, pool.owner.type), eq(recordingUsage.ownerId, pool.owner.id), gte(recordingUsage.requestedAt, pool.since));

/** Seconds spoken for: what was recorded, plus everything reserved by recordings in progress. New starts are checked against this. */
export async function committedSeconds(pool: RecordingPool, exec: Pick<Database, "select"> = db, exceptId?: string): Promise<number> {
  const [row] = await exec
    .select({
      seconds: sql<number>`COALESCE(SUM(CASE WHEN ${recordingUsage.status} IN ('reserved', 'active') THEN ${recordingUsage.reservedSeconds} WHEN ${recordingUsage.status} IN ('stopped', 'settled') THEN ${recordingUsage.usedSeconds} ELSE 0 END), 0)::int`,
    })
    .from(recordingUsage)
    .where(and(inPool(pool), exceptId ? ne(recordingUsage.id, exceptId) : undefined));
  return Number(row?.seconds ?? 0);
}

/** Seconds actually recorded, for display. A recording in progress counts the time it has run. */
export async function recordingSecondsUsed(pool: RecordingPool): Promise<number> {
  const [row] = await db
    .select({
      seconds: sql<number>`COALESCE(SUM(CASE WHEN ${recordingUsage.status} = 'active' THEN GREATEST(0, EXTRACT(EPOCH FROM (now() - ${recordingUsage.startedAt})))::int WHEN ${recordingUsage.status} IN ('stopped', 'settled') THEN ${recordingUsage.usedSeconds} ELSE 0 END), 0)::int`,
    })
    .from(recordingUsage)
    .where(inPool(pool));
  return Number(row?.seconds ?? 0);
}

// ——— checks ———

/** Members plus pending invitations must stay within the workspace's member limit. */
export async function assertCanAddMember(workspaceId: string, adding = 1) {
  const wp = await workspacePlan(workspaceId);
  const [{ members }] = await db.select({ members: count() }).from(workspaceMembers).where(eq(workspaceMembers.workspaceId, workspaceId));
  const [{ pending }] = await db
    .select({ pending: count() })
    .from(invitations)
    .where(and(eq(invitations.workspaceId, workspaceId), eq(invitations.status, "pending"), gte(invitations.expiresAt, new Date())));
  if (members + pending + adding > wp.limits.workspaceMembers) {
    throw new EntitlementError(
      "workspace_members",
      wp.plan === "team"
        ? `All ${wp.limits.workspaceMembers} paid seats are taken. Add seats to invite more people.`
        : `This workspace can have ${wp.limits.workspaceMembers} members on the ${wp.plan === "trial" ? "trial" : PLANS[wp.plan as PlanId].name} plan. Upgrade to Team to add more.`,
      { type: "workspace", id: workspaceId }
    );
  }
  return { members, pending, limit: wp.limits.workspaceMembers };
}

/** Owned workspaces without their own Team subscription count against the owner's limit. */
export async function assertCanCreateWorkspace(userId: string) {
  const { limits } = await limitsForUser(userId);
  const owned = await db
    .select({ id: workspaces.id })
    .from(workspaceMembers)
    .innerJoin(workspaces, eq(workspaces.id, workspaceMembers.workspaceId))
    .where(and(eq(workspaceMembers.userId, userId), eq(workspaceMembers.role, "owner"), isNull(workspaces.deletedAt)));
  if (owned.length === 0) return;
  const teamSubs = await db
    .select()
    .from(subscriptions)
    .where(and(eq(subscriptions.ownerType, "workspace"), inArray(subscriptions.ownerId, owned.map((o) => o.id))));
  const onTeam = new Set(teamSubs.filter((s) => s.plan === "team" && subscriptionIsLive(s)).map((s) => s.ownerId));
  const counted = owned.filter((o) => !onTeam.has(o.id)).length;
  if (counted >= limits.ownedWorkspaces) {
    throw new EntitlementError(
      "owned_workspaces",
      "You already own a workspace on your current plan. Move it to Team, or upgrade, to create another.",
      { type: "user", id: userId }
    );
  }
}

export async function assertCalendarAllowed(userId: string) {
  const { limits } = await limitsForUser(userId);
  if (!limits.calendarIntegration) {
    throw new EntitlementError("calendar", "Calendar integration is part of Pro and Team.", { type: "user", id: userId });
  }
}

export async function assertExportAllowed(owner: BillingOwner) {
  const limits = owner.type === "workspace" ? (await workspacePlan(owner.id)).limits : (await limitsForUser(owner.id)).limits;
  if (!limits.workspaceExport) throw new EntitlementError("export", "Export is part of Pro and Team.", owner);
}

/** Participant ceiling for a meeting, for admission checks and the Stream call limit. */
export async function participantLimit(meeting: { workspaceId: string | null; createdBy: string }): Promise<number> {
  return (await meetingPlan(meeting)).limits.maxParticipants;
}

/** Recording retention for an owner, including the post-downgrade grace. */
export async function retentionDaysFor(owner: BillingOwner): Promise<number> {
  const limits = owner.type === "workspace" ? (await workspacePlan(owner.id)).limits : (await limitsForUser(owner.id)).limits;
  // A paid plan that ended recently keeps its longer retention for the grace period.
  const ended = await db
    .select({ endedAt: subscriptions.endedAt, currentPeriodEnd: subscriptions.currentPeriodEnd })
    .from(subscriptions)
    .where(and(eq(subscriptions.ownerType, owner.type), eq(subscriptions.ownerId, owner.id), or(eq(subscriptions.status, "canceled"), eq(subscriptions.status, "paused"))));
  const graceUntil = Math.max(0, ...ended.map((e) => (e.endedAt ?? e.currentPeriodEnd)?.getTime() ?? 0)) + GRACE.downgradeRecordingDays * DAY;
  if (graceUntil > Date.now()) return effectiveRetentionDays(Math.max(limits.recordingRetentionDays, PLANS.pro.limits.recordingRetentionDays));
  return effectiveRetentionDays(limits.recordingRetentionDays);
}

/** A user-facing explanation for an entitlement failure (actions return this as their error message). */
export function entitlementMessage(e: unknown): string | null {
  return e instanceof EntitlementError ? e.message : null;
}
