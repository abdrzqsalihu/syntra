import type { Metadata } from "next";

import { LegalDoc } from "@/components/marketing/LegalDoc";
import { effectiveRetentionDays, LIFECYCLE, PLANS } from "@/lib/billing/plans";

export const metadata: Metadata = {
  title: "Privacy Policy",
  description: "What Syntra collects, why, who processes it, how long it is kept and how to delete it.",
  alternates: { canonical: "/privacy" },
};

export default function PrivacyPage() {
  return (
    <LegalDoc title="Privacy Policy" updated="29 December 2026">
      <h2>Who we are</h2>
      <p>
        Syntra is operated by [legal entity name], [registered address], Nigeria (&quot;Syntra&quot;, &quot;we&quot;). For privacy questions or requests, contact
        [privacy contact email].
      </p>

      <h2>What we collect</h2>
      <ul>
        <li>
          <strong>Account details</strong>: your name, email address and profile photo, managed by our sign-in provider.
        </li>
        <li>
          <strong>Workspace and meeting records</strong>: workspaces, memberships and roles; meetings you schedule or join, with their times, invitees (email addresses
          you add) and attendance (who joined and when).
        </li>
        <li>
          <strong>What you write</strong>: notes, decisions, tasks and meeting chat messages.
        </li>
        <li>
          <strong>Recordings</strong>: only when a host or meeting admin starts one. Everyone in the call sees that recording is on.
        </li>
        <li>
          <strong>Guests</strong>: the display name a guest enters to join a meeting.
        </li>
        <li>
          <strong>Calendar access</strong>, if you connect Google Calendar or Outlook: an access token (stored encrypted) used to add Syntra meetings to your
          calendar, update or cancel them, and read your busy times (not the details of your other events).
        </li>
        <li>
          <strong>Billing</strong>: plan, subscription status and invoice records. Card, bank and payment details are collected and held by Bachs, not by Syntra.
        </li>
        <li>
          <strong>Technical data</strong>: browser push subscriptions you turn on, error reports, and request logs including IP addresses, used for security and
          rate limiting.
        </li>
      </ul>
      <p>Live audio and video travel through our video provider during a call. Syntra does not store them unless the meeting is recorded.</p>

      <h2>Why we use it</h2>
      <ul>
        <li>To provide the service you asked for: meetings, workspaces, notes, tasks, chat, recordings, invitations and reminders (performance of a contract).</li>
        <li>To bill paid plans and run the free trial (contract; legal obligations for tax records).</li>
        <li>To keep Syntra secure and working: abuse prevention, rate limiting, error monitoring (legitimate interests).</li>
        <li>To send service email such as reminders, invitations and billing notices. You can turn meeting emails off in Settings.</li>
      </ul>
      <p>We do not sell personal data, and we do not use your meetings, notes or recordings to train AI models.</p>

      <h2>Who processes it for us</h2>
      <ul>
        <li>Clerk: sign-in and account management</li>
        <li>Stream: video calls and recording</li>
        <li>Neon: database hosting</li>
        <li>Vercel: application hosting and error logs</li>
        <li>Resend: email delivery</li>
        <li>Bachs: payments and the billing portal (Bachs&apos; own privacy notice applies to checkout)</li>
        <li>Google and Microsoft: only if you connect your calendar</li>
        <li>Your browser&apos;s push service (for example Google, Mozilla or Apple): only if you turn on notifications</li>
        <li>Sentry: error reports, only if error monitoring is turned on</li>
      </ul>
      <p>Some of these providers process data outside Nigeria, including in the United States and the European Union. [Describe transfer safeguards.]</p>

      <h2>How long we keep it</h2>
      <ul>
        <li>
          {(() => {
            const free = effectiveRetentionDays(PLANS.free.limits.recordingRetentionDays);
            const paid = effectiveRetentionDays(PLANS.pro.limits.recordingRetentionDays);
            return free === paid ? `Recordings: ${free} days on every plan, then deleted.` : `Recordings: ${free} days on Free, ${paid} days on Pro and Team, then deleted.`;
          })()} You
          are told before a recording is deleted.
        </li>
        <li>Meetings, notes, tasks and chat: for as long as the workspace or your account exists.</li>
        <li>
          Deleted workspaces: restorable for {LIFECYCLE.workspacePurgeDays} days, then permanently deleted with everything in them.
        </li>
        <li>Read notifications: {LIFECYCLE.readNotificationRetentionDays} days. Email delivery logs: {LIFECYCLE.emailLogRetentionDays} days.</li>
        <li>Invoices and billing records: as long as tax law requires.</li>
      </ul>

      <h2>Deleting your account</h2>
      <p>
        You can delete your account in Settings → Account. Your personal meetings and their notes, tasks, chat and recordings are deleted. Workspaces you own pass to
        their longest-standing admin (or member); a workspace with no one else in it is deleted. What you contributed to other people&apos;s workspaces stays with
        that workspace, shown as &quot;Deleted user&quot;. A one-way fingerprint of your email address is kept so that the free trial can&apos;t be claimed again.
      </p>

      <h2>Your rights</h2>
      <p>
        Depending on where you live (including under the Nigeria Data Protection Act 2023 and the GDPR), you can ask to access, correct, export or delete your
        data, or object to some processing. Pro and Team users can export their data from Settings. For anything else, contact [privacy contact email]. You can also
        complain to the Nigeria Data Protection Commission or your local authority.
      </p>

      <h2>Recording and consent</h2>
      <p>
        Hosts are responsible for telling participants, and getting their consent where the law requires it, before recording. Syntra shows everyone in the call
        when a recording is running.
      </p>

      <h2>Changes</h2>
      <p>We&apos;ll post changes here and, for significant ones, tell account holders by email before they take effect.</p>
    </LegalDoc>
  );
}
