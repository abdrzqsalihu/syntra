import { Metadata } from "next";
import React, { ReactNode } from "react";

import { listMyMeetings } from "@/actions/library.actions";
import { listMyWorkspaces } from "@/actions/workspace.actions";
import AppShell from "@/components/shell/AppShell";
import ShellProvider from "@/components/shell/ShellProvider";
import { deriveMeetingStatus } from "@/lib/meeting-status";

// Every page here is per-user (Clerk session), so never attempt static prerendering --
// otherwise the actions' try/catch logs Next's dynamic-usage bailout as an error at build time.
export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: { default: "Syntra", template: "%s · Syntra" },
  description: "Video meetings for teams, with notes and tasks built in.",
  // Private, per-user pages.
  robots: { index: false, follow: false },
};

// Product pages are all server actions; the Stream client is only created in
// the room (meeting/[id]), so nothing here waits on a video connection.
export default async function HomeLayout({ children }: { children: ReactNode }) {
  const [workspaces, meetings] = await Promise.all([listMyWorkspaces(), listMyMeetings()]);
  const rows = meetings.ok ? meetings.data : [];
  const stats = {
    upcoming: rows.filter((m) => deriveMeetingStatus(m) === "scheduled").length,
    live: rows.filter((m) => deriveMeetingStatus(m) === "live").length,
    recordings: rows.reduce((n, m) => n + m.recordingCount, 0),
  };
  return (
    <ShellProvider initialWorkspaces={workspaces.ok ? workspaces.data : []} stats={stats}>
      <AppShell>{children}</AppShell>
    </ShellProvider>
  );
}
