import { adminSearchUsers, adminUserDetail } from "@/actions/admin.actions";
import { UserControls } from "@/components/admin/AdminControls";
import { Panel, PanelHeader, Pill } from "@/components/ui/bits";

const day = (d: Date | null) => (d ? new Date(d).toISOString().slice(0, 10) : "");

export default async function AdminUsersPage({ searchParams }: { searchParams: Promise<{ q?: string; id?: string }> }) {
  const { q = "", id } = await searchParams;
  const [rows, detail] = await Promise.all([adminSearchUsers(q), id ? adminUserDetail(id) : null]);
  return (
    <>
      <form className="flex gap-2">
        <input name="q" defaultValue={q} placeholder="Email, name or user id" className="h-10 w-full max-w-md rounded-full bg-sunken px-4 text-[13.5px] outline-none ring-1 ring-inset ring-hairline" />
        <button className="h-10 rounded-full bg-tile px-4 text-[13px] font-semibold ring-1 ring-inset ring-hairline">Search</button>
      </form>

      {detail && (
        <Panel>
          <PanelHeader
            title={detail.name}
            subtitle={`${detail.email} · ${detail.id}`}
            actions={
              <a href={q ? `/admin/users?q=${encodeURIComponent(q)}` : "/admin/users"} className="text-[12.5px] font-semibold text-content-3 hover:text-content">
                Close
              </a>
            }
          />
          <div className="flex flex-col gap-4 px-5 pb-5 text-[13px]">
            <div className="flex flex-wrap gap-2">
              <Pill tone="brand">{detail.plan}</Pill>
              {detail.trialEndsAt && <Pill>Trial until {day(detail.trialEndsAt)}</Pill>}
              {detail.suspendedAt && <Pill tone="live">Suspended {day(detail.suspendedAt)}</Pill>}
              {detail.deletedAt && <Pill tone="muted">Deleted {day(detail.deletedAt)}</Pill>}
              <Pill>Joined {day(detail.createdAt)}</Pill>
              <Pill>{detail.meetingCount} meetings created</Pill>
            </div>
            {!detail.deletedAt && (
              <UserControls userId={detail.id} name={detail.name} suspended={!!detail.suspendedAt} trialActive={!!detail.trialEndsAt && new Date(detail.trialEndsAt) > new Date()} />
            )}
            <div>
              <p className="mb-1 font-semibold text-content-2">Workspaces</p>
              <ul className="text-content-2">
                {detail.memberships.map((m) => (
                  <li key={m.workspaceId}>
                    <a href={`/admin/workspaces?q=${encodeURIComponent(m.workspaceId)}`} className="font-semibold text-content hover:underline">
                      {m.name}
                    </a>{" "}
                    · {m.role}
                    {m.deletedAt ? " · deleted" : ""}
                  </li>
                ))}
                {detail.memberships.length === 0 && <li className="text-content-3">None</li>}
              </ul>
            </div>
            <div>
              <p className="mb-1 font-semibold text-content-2">Personal subscriptions</p>
              <ul className="text-content-2">
                {detail.subscriptions.map((s) => (
                  <li key={s.id}>
                    {s.plan} {s.interval} · {s.status}
                    {s.currentPeriodEnd ? ` · period ends ${day(s.currentPeriodEnd)}` : ""}
                  </li>
                ))}
                {detail.subscriptions.length === 0 && <li className="text-content-3">None</li>}
              </ul>
            </div>
          </div>
        </Panel>
      )}

      <Panel>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[640px] text-[12.5px]">
            <thead>
              <tr className="text-left text-content-3">
                <th className="px-5 py-3 font-semibold">Name</th>
                <th className="py-3 font-semibold">Email</th>
                <th className="py-3 font-semibold">Plan</th>
                <th className="py-3 font-semibold">Joined</th>
                <th className="px-5 py-3 font-semibold">State</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-hairline">
              {rows.length === 0 && (
                <tr>
                  <td colSpan={5} className="px-5 py-4 text-content-3">
                    {q ? `No account matches “${q}”.` : "No accounts yet."}
                  </td>
                </tr>
              )}
              {rows.map((u) => (
                <tr key={u.id}>
                  <td className="px-5 py-2">
                    <a href={`/admin/users?q=${encodeURIComponent(q)}&id=${u.id}`} className="font-semibold hover:underline">
                      {u.name}
                    </a>
                  </td>
                  <td className="py-2 text-content-2">{u.email}</td>
                  <td className="py-2">{u.plan}</td>
                  <td className="py-2 text-content-3">{day(u.createdAt)}</td>
                  <td className="px-5 py-2 text-content-3">{u.deletedAt ? "deleted" : u.suspendedAt ? "suspended" : "active"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Panel>
    </>
  );
}
