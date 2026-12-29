import type { Metadata } from "next";

import { LegalDoc } from "@/components/marketing/LegalDoc";
import { effectiveRetentionDays, GRACE, PLANS, TRIAL, priceLabel } from "@/lib/billing/plans";

export const metadata: Metadata = {
  title: "Terms of Service",
  description: "The terms for using Syntra: accounts, plans, the free trial, billing, acceptable use and recordings.",
  alternates: { canonical: "/terms" },
};

export default function TermsPage() {
  return (
    <LegalDoc title="Terms of Service" updated="29 December 2026">
      <h2>The agreement</h2>
      <p>
        These terms are between you and [legal entity name], [registered address], Nigeria. By creating an account or joining a meeting you agree to them. If you use
        Syntra for an organisation, you confirm you can accept these terms for it.
      </p>

      <h2>Your account</h2>
      <p>Keep your sign-in secure and your details accurate. You&apos;re responsible for what happens under your account and in workspaces you own.</p>

      <h2>Plans</h2>
      <ul>
        <li>
          <strong>Free</strong>: no charge, with limits on meeting size ({PLANS.free.limits.maxParticipants} people), recording ({PLANS.free.limits.recordingHoursPerMonth}{" "}
          hours a month, kept {effectiveRetentionDays(PLANS.free.limits.recordingRetentionDays)} days) and workspace size ({PLANS.free.limits.workspaceMembers} members).
        </li>
        <li>
          <strong>Pro</strong>: {priceLabel("pro", "month")}, or {priceLabel("pro", "year")} billed yearly.
        </li>
        <li>
          <strong>Team</strong>: {priceLabel("team", "month")}, or {priceLabel("team", "year")} billed yearly.
        </li>
      </ul>
      <p>Current limits are shown in the app. Prices exclude taxes, which are added at checkout where they apply.</p>

      <h2>Free trial</h2>
      <p>
        New accounts may get a {TRIAL.days}-day trial of paid features. No card is needed and nothing is charged. When the trial ends, the account moves to Free
        automatically and nothing is deleted. One trial per person: we may decline or end trials that are being reclaimed with new accounts.
      </p>

      <h2>Billing</h2>
      <p>
        Payments are processed by Bachs, our payment provider. Plans paid in US dollars renew automatically until cancelled. You can cancel at any time: the plan
        stays active until the end of the period you&apos;ve paid for. If a renewal payment fails, the plan keeps working for up to {GRACE.pastDueDays} days while
        payment is retried, then the account or workspace moves to Free. Plans paid in naira are paid in advance for one or twelve months and do not renew or charge
        automatically; when the period ends without a new payment, the account or workspace moves to Free. Refunds: [refund policy].
      </p>

      <h2>Acceptable use</h2>
      <ul>
        <li>No illegal content or activity, harassment, or infringement of others&apos; rights.</li>
        <li>No recording people without the notice and consent the law requires.</li>
        <li>No attempts to break, overload or get around Syntra&apos;s security or limits, and no automated sign-ups.</li>
        <li>No reselling the service without our written permission.</li>
      </ul>

      <h2>Recordings</h2>
      <p>
        Whoever starts a recording is responsible for telling everyone in the call and getting any consent required where they and the participants are. Recordings are
        deleted after the retention period of the plan they were made on.
      </p>

      <h2>Your content</h2>
      <p>
        You own what you put into Syntra. You give us the permission we need to store, process and show it to the people you share it with, only to run the service.
        Workspace owners and admins control their workspace&apos;s content.
      </p>

      <h2>Suspension and ending</h2>
      <p>
        We may suspend accounts or workspaces that break these terms or put others at risk, and will tell you why unless the law or safety prevents it. You can delete
        your account at any time; see the Privacy Policy for what happens to your data.
      </p>

      <h2>Availability and liability</h2>
      <p>[Service availability, warranty disclaimer, limitation of liability and indemnity: to be drafted with counsel.]</p>

      <h2>Governing law</h2>
      <p>[Governing law and venue.]</p>

      <h2>Changes</h2>
      <p>We&apos;ll post changes here and tell account holders about significant ones before they take effect.</p>
    </LegalDoc>
  );
}
