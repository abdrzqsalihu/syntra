import { notFound } from "next/navigation";
import type { ReactNode } from "react";

import { getWorkspace } from "@/actions/workspace.actions";
import WorkspaceMasthead from "@/components/workspace/WorkspaceMasthead";

/** Every workspace page shares one header: identity, primary action and the three sections. */
export default async function WorkspaceLayout({ params, children }: { params: Promise<{ id: string }>; children: ReactNode }) {
  const { id } = await params;
  const ws = await getWorkspace(id);
  if (!ws.ok) notFound();

  return (
    <div className="mx-auto w-full max-w-[1480px]">
      <WorkspaceMasthead id={id} name={ws.data.name} role={ws.data.role} />
      {children}
    </div>
  );
}
