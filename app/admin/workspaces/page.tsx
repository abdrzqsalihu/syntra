import { adminListWorkspaces } from "@/actions/admin.actions";
import { WorkspaceControls } from "@/components/admin/AdminControls";
import { Panel } from "@/components/ui/bits";

const day = (d: Date | null) => (d ? new Date(d).toISOString().slice(0, 10) : "");

export default async function AdminWorkspacesPage({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const { q = "" } = await searchParams;
  const rows = await adminListWorkspaces(q);
  return (
    <>
      <form className="flex gap-2">
        <input name="q" defaultValue={q} placeholder="Workspace name or id" className="h-10 w-full max-w-md rounded-full bg-sunken px-4 text-[13.5px] outline-none ring-1 ring-inset ring-hairline" />
        <button className="h-10 rounded-full bg-tile px-4 text-[13px] font-semibold ring-1 ring-inset ring-hairline">Search</button>
      </form>
      <Panel>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[720px] text-[12.5px]">
            <thead>
              <tr className="text-left text-content-3">
                <th className="px-5 py-3 font-semibold">Workspace</th>
                <th className="py-3 font-semibold">Plan</th>
                <th className="py-3 font-semibold">Members</th>
                <th className="py-3 font-semibold">Meetings</th>
                <th className="py-3 font-semibold">Created</th>
                <th className="py-3 font-semibold">State</th>
                <th className="px-5 py-3" />
              </tr>
            </thead>
            <tbody className="divide-y divide-hairline">
              {rows.length === 0 && (
                <tr>
                  <td colSpan={7} className="px-5 py-4 text-content-3">
                    {q ? `No workspace matches “${q}”.` : "No workspaces yet."}
                  </td>
                </tr>
              )}
              {rows.map((w) => (
                <tr key={w.id}>
                  <td className="px-5 py-2">
                    <span className="font-semibold">{w.name}</span>
                    <span className="block font-mono text-[11px] text-content-3">{w.id}</span>
                  </td>
                  <td className="py-2">{w.plan}</td>
                  <td className="py-2 font-mono">{w.members}</td>
                  <td className="py-2 font-mono">{w.meetings}</td>
                  <td className="py-2 text-content-3">{day(w.createdAt)}</td>
                  <td className="py-2 text-content-3">{w.deletedAt ? `deleted ${day(w.deletedAt)}` : w.suspendedAt ? "suspended" : "active"}</td>
                  <td className="px-5 py-2 text-right">
                    <WorkspaceControls workspaceId={w.id} name={w.name} suspended={!!w.suspendedAt} deleted={!!w.deletedAt} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Panel>
    </>
  );
}
