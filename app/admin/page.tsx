import { adminAuditHistory, adminFailures, adminOverview, adminScheduledJobs } from "@/actions/admin.actions";
import { RetryEmail, RetryWebhook, SendTestError } from "@/components/admin/AdminControls";
import { Panel, PanelHeader, Pill } from "@/components/ui/bits";

const when = (d: Date | null) => (d ? new Date(d).toISOString().replace("T", " ").slice(0, 16) + " UTC" : "");

const HEALTH: Record<string, string> = {
  database: "Database",
  stream: "Video (Stream)",
  email: "Email (Resend)",
  billing: "Billing (Bachs)",
  billingUsd: "USD products",
  clerkWebhook: "Clerk webhook",
  cron: "Scheduled jobs",
  push: "Browser push",
  calendar: "Calendar sync",
  monitoring: "Error monitoring",
};

function healthItem(k: string, v: unknown): { label: string; value: string; tone: "ok" | "neutral" | "warn" } {
  if (k === "trialsFrom")
    return {
      label: "Trials",
      value: v ? `automatic for accounts from ${String(v).slice(0, 10)}` : "off until TRIAL_ELIGIBLE_FROM is set",
      tone: v ? "ok" : "warn",
    };
  if (k === "billingEnv")
    return { label: "Bachs keys", value: v ? String(v) : "none", tone: v === "production" ? "ok" : "neutral" };
  if (k === "database")
    return {
      label: HEALTH[k],
      value: String(v),
      tone: v === "reachable" ? "ok" : "warn",
    };
  return {
    label: HEALTH[k] ?? k,
    value: v ? "configured" : "not configured",
    tone: v ? "ok" : "warn",
  };
}

export default async function AdminOverviewPage() {
  const [o, failures, audit, jobs] = await Promise.all([adminOverview(), adminFailures(), adminAuditHistory(), adminScheduledJobs()]);
  const stats: [string, string | number][] = [
    ["Users", o.users],
    ["Workspaces", o.workspaces],
    ["Meetings (30 days)", o.meetings30d],
    ["Recorded hours (30 days)", o.recordingHours30d],
    ["Active subscriptions", o.activeSubscriptions],
    ["Past due", o.pastDue],
    ["Active trials", o.activeTrials],
    ["Failed webhooks", o.failedWebhooks],
    ["Failed emails", o.failedEmails],
  ];
  return (
    <>
      <Panel className="p-5">
        <dl className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-5">
          {stats.map(([k, v]) => (
            <div key={k}>
              <dt className="text-[12px] text-content-3">{k}</dt>
              <dd className="font-mono text-[20px] font-bold tabular-nums">{v}</dd>
            </div>
          ))}
        </dl>
      </Panel>

      <Panel>
        <PanelHeader title="Health and configuration" subtitle="Whether each dependency is configured in this deployment (not whether it is verified working)" />
        <ul className="flex flex-wrap gap-2 px-5 pb-5">
          {Object.entries(o.health).map(([k, v]) => {
            const h = healthItem(k, v);
            return (
              <li key={k}>
                <Pill tone={h.tone}>
                  {h.label}: {h.value}
                </Pill>
              </li>
            );
          })}
        </ul>
      </Panel>

      <Panel>
        <PanelHeader
          title="Scheduled jobs"
          subtitle="Called by cron-job.org (docs/launch.md). Late means no finished run within the expected window."
          actions={<SendTestError />}
        />
        <div className="overflow-x-auto">
          <table className="w-full min-w-[640px] text-[12.5px]">
            <tbody className="divide-y divide-hairline">
              {jobs.map((j) => (
                <tr key={j.job}>
                  <td className="px-5 py-2 font-semibold">{j.job}</td>
                  <td className="py-2">
                    <Pill tone={j.late ? "warn" : j.ok ? "ok" : "warn"}>{j.late ? (j.lastFinishedAt ? "late" : "never run") : j.ok ? "ok" : "step failed"}</Pill>
                  </td>
                  <td className="py-2 text-content-3">{j.lastFinishedAt ? when(j.lastFinishedAt) : ""}</td>
                  <td className="py-2 font-mono tabular-nums text-content-3">{j.runs} runs</td>
                  <td className="max-w-[360px] truncate px-5 py-2 text-content-3" title={j.lastError ?? ""}>
                    {j.lastError ? `failed: ${j.lastError}` : j.deferred ? `deferred: ${j.deferred}` : ""}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Panel>

      <Panel>
        <PanelHeader title="Failed webhook events" subtitle="Retried automatically up to 6 times; Retry resets the count" />
        <div className="overflow-x-auto">
          <table className="w-full min-w-[640px] text-[12.5px]">
            <tbody className="divide-y divide-hairline">
              {failures.hooks.length === 0 && (
                <tr>
                  <td className="px-5 pb-5 text-content-3">None.</td>
                </tr>
              )}
              {failures.hooks.map((h) => (
                <tr key={`${h.source}:${h.id}`}>
                  <td className="px-5 py-2 font-semibold">{h.source}</td>
                  <td className="py-2">{h.eventType}</td>
                  <td className="py-2 font-mono">{h.attempts}</td>
                  <td className="max-w-[420px] truncate py-2 text-content-3" title={h.lastError ?? ""}>
                    {h.lastError}
                  </td>
                  <td className="py-2 text-content-3">{when(h.receivedAt)}</td>
                  <td className="px-5 py-2 text-right">
                    <RetryWebhook source={h.source} id={h.id} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Panel>

      <Panel>
        <PanelHeader title="Failed emails" />
        <div className="overflow-x-auto">
          <table className="w-full min-w-[640px] text-[12.5px]">
            <tbody className="divide-y divide-hairline">
              {failures.emails.length === 0 && (
                <tr>
                  <td className="px-5 pb-5 text-content-3">None.</td>
                </tr>
              )}
              {failures.emails.map((e) => (
                <tr key={e.id}>
                  <td className="px-5 py-2">{e.type}</td>
                  <td className="py-2">{e.toEmail}</td>
                  <td className="py-2 font-mono">{e.attempts}</td>
                  <td className="max-w-[380px] truncate py-2 text-content-3" title={e.lastError ?? ""}>
                    {e.lastError}
                  </td>
                  <td className="px-5 py-2 text-right">
                    <RetryEmail id={e.id} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Panel>

      <Panel>
        <PanelHeader title="Admin activity" subtitle="Every change made from this area" />
        <ul className="divide-y divide-hairline px-5 pb-5 text-[12.5px]">
          {audit.length === 0 && <li className="text-content-3">Nothing yet.</li>}
          {audit.map((a) => (
            <li key={a.id} className="flex flex-wrap gap-x-3 gap-y-0.5 py-2">
              <span className="w-full shrink-0 text-content-3 sm:w-40">{when(a.createdAt)}</span>
              <span className="font-semibold">{a.action}</span>
              <span className="text-content-2">
                {a.targetType} {a.targetId}
              </span>
              <span className="ml-auto truncate font-mono text-content-3">{a.adminId}</span>
            </li>
          ))}
        </ul>
      </Panel>
    </>
  );
}
