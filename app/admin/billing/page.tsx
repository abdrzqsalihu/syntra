import { adminBilling } from "@/actions/admin.actions";
import { Panel, PanelHeader, Pill } from "@/components/ui/bits";

const day = (d: Date | null) => (d ? new Date(d).toISOString().slice(0, 10) : "");

/** Subscriptions, past-due first. Changes to a subscription are made in Bachs, which notifies Syntra. */
export default async function AdminBillingPage() {
  const rows = await adminBilling();
  return (
    <Panel>
      <PanelHeader title="Subscriptions" subtitle="Past due first. Refunds, cancellations and plan changes are made in the Bachs dashboard; its webhooks update Syntra. Prepaid rows are naira periods." />
      <div className="overflow-x-auto">
        <table className="w-full min-w-[720px] text-[12.5px]">
          <thead>
            <tr className="text-left text-content-3">
              <th className="px-5 py-3 font-semibold">Owner</th>
              <th className="py-3 font-semibold">Plan</th>
              <th className="py-3 font-semibold">Status</th>
              <th className="py-3 font-semibold">Seats</th>
              <th className="py-3 font-semibold">Period ends</th>
              <th className="px-5 py-3 font-semibold">Updated</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-hairline">
            {rows.length === 0 && (
              <tr>
                <td className="px-5 py-4 text-content-3" colSpan={6}>
                  No subscriptions yet.
                </td>
              </tr>
            )}
            {rows.map((s) => (
              <tr key={s.id}>
                <td className="px-5 py-2">
                  <a href={s.ownerType === "user" ? `/admin/users?id=${s.ownerId}` : `/admin/workspaces?q=${s.ownerId}`} className="font-mono text-[11.5px] hover:underline">
                    {s.ownerType}:{s.ownerId}
                  </a>
                </td>
                <td className="py-2">
                  {s.plan} · {s.interval}
                </td>
                <td className="py-2">
                  <Pill tone={s.status === "past_due" ? "warn" : s.status === "active" ? "ok" : "muted"}>{s.status}</Pill>
                  {s.cancelAtPeriodEnd && <span className="ml-2 text-content-3">cancels at period end</span>}
                  {s.pastDueSince && <span className="ml-2 text-content-3">since {day(s.pastDueSince)}</span>}
                </td>
                <td className="py-2 font-mono">{s.seats}</td>
                <td className="py-2 text-content-3">{day(s.currentPeriodEnd)}</td>
                <td className="px-5 py-2 text-content-3">{day(s.updatedAt)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Panel>
  );
}
