import "server-only";

import { checkoutConfigured } from "./bachs";
import { COLLECTION, effectiveRetentionDays, PLANS, PRICES, RECORDING_STORAGE, TRIAL, trialOpen, yearlySaving, type Currency, type PlanId } from "./plans";

/**
 * What the pricing page and the in-app plan comparison show, built from
 * plans.ts and the deployment's real state (checkout configured, trial
 * open, recording storage in place) for the visitor's currency (decided per
 * request by lib/billing/currency.ts). Every allowance here is one the
 * server enforces through lib/billing/entitlements.ts, and every price is
 * the one checkout charges; nothing is written by hand.
 */

export type CatalogPlan = {
  id: PlanId;
  name: string;
  tagline: string;
  prices: { month: number; year: number } | null;
  perSeat: boolean;
  highlights: string[];
};

export type ComparisonRow = { label: string; hint?: string; values: Record<PlanId, string | boolean> };

export type PricingCatalog = {
  currency: Currency;
  /** USD renews automatically; NGN is paid ahead for 1 or 12 months and never renews by itself. */
  collection: "subscription" | "prepaid";
  checkoutOpen: boolean;
  trial: { open: boolean; days: number; recordingHours: number; workspaceMembers: number };
  yearlySavingPct: number;
  storageExternal: boolean;
  plans: CatalogPlan[];
  rows: ComparisonRow[];
};

const days = (d: number) => (d >= 365 && d % 365 === 0 ? (d === 365 ? "1 year" : `${d / 365} years`) : `${d} days`);
const hrs = (h: number) => `${h} ${h === 1 ? "hour" : "hours"}`;

export function pricingCatalog(currency: Currency = "USD"): PricingCatalog {
  const f = PLANS.free.limits;
  const p = PLANS.pro.limits;
  const t = PLANS.team.limits;
  const keep = {
    free: days(effectiveRetentionDays(f.recordingRetentionDays)),
    pro: days(effectiveRetentionDays(p.recordingRetentionDays)),
    team: days(effectiveRetentionDays(t.recordingRetentionDays)),
  };
  const prices = PRICES[currency];

  return {
    currency,
    collection: COLLECTION[currency],
    checkoutOpen: checkoutConfigured(currency),
    trial: { open: trialOpen(), days: TRIAL.days, recordingHours: TRIAL.recordingHours, workspaceMembers: TRIAL.workspaceMembers },
    yearlySavingPct: yearlySaving(currency),
    storageExternal: RECORDING_STORAGE.external(),
    plans: [
      {
        id: "free",
        name: "Free",
        tagline: "For your own calls and a small team trying Syntra.",
        prices: null,
        perSeat: false,
        highlights: [
          `Up to ${f.maxParticipants} people in a call`,
          `${hrs(f.recordingHoursPerMonth)} of recording a month, kept ${keep.free}`,
          `One workspace with up to ${f.workspaceMembers} members`,
          "Notes, decisions, tasks and chat on every meeting",
        ],
      },
      {
        id: "pro",
        name: "Pro",
        tagline: "For people who run meetings every week.",
        prices: prices.pro,
        perSeat: false,
        highlights: [
          `Up to ${p.maxParticipants} people in a call`,
          `${hrs(p.recordingHoursPerMonth)} of recording a month, kept ${keep.pro}`,
          "Google Calendar and Outlook: invitations, updates and busy times",
          "Export everything as a ZIP",
        ],
      },
      {
        id: "team",
        name: "Team",
        tagline: "For a workspace the whole team pays for together.",
        prices: prices.team,
        perSeat: true,
        highlights: [
          "Billed per seat: every workspace member is a seat, guests are free",
          `${hrs(t.recordingHoursPerMonth)} of recording per seat a month, pooled`,
          `Up to ${t.maxParticipants} people in a call, recordings kept ${keep.team}`,
          "Calendar integration and workspace export",
        ],
      },
    ],
    rows: [
      { label: "People in a call", hint: "Guests included", values: { free: String(f.maxParticipants), pro: String(p.maxParticipants), team: String(t.maxParticipants) } },
      { label: "Longest call", values: { free: `${f.maxMeetingDurationMinutes / 60} hours`, pro: `${p.maxMeetingDurationMinutes / 60} hours`, team: `${t.maxMeetingDurationMinutes / 60} hours` } },
      { label: "Recording each month", values: { free: hrs(f.recordingHoursPerMonth), pro: hrs(p.recordingHoursPerMonth), team: `${hrs(t.recordingHoursPerMonth)} per seat, pooled` } },
      { label: "Recordings kept for", values: { free: keep.free, pro: keep.pro, team: keep.team } },
      { label: "Workspaces you can own", values: { free: String(f.ownedWorkspaces), pro: String(p.ownedWorkspaces), team: "One per Team subscription" } },
      { label: "Members per workspace", hint: "Pending invitations count", values: { free: String(f.workspaceMembers), pro: String(p.workspaceMembers), team: "As many seats as you pay for" } },
      { label: "Guests", hint: "People joining by link", values: { free: "Free, through the waiting room", pro: "Free, through the waiting room", team: "Free, never a seat" } },
      { label: "Notes, decisions, tasks and chat", values: { free: true, pro: true, team: true } },
      { label: "Email invitations with calendar files", values: { free: true, pro: true, team: true } },
      { label: "Google Calendar and Outlook", values: { free: f.calendarIntegration, pro: p.calendarIntegration, team: t.calendarIntegration } },
      { label: "Workspace and personal export", values: { free: f.workspaceExport, pro: p.workspaceExport, team: t.workspaceExport } },
    ],
  };
}
