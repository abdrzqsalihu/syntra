import type { Metadata } from "next";

import { listMyMeetings, listMyOpenTasks, listMyRecordings } from "@/actions/library.actions";
import HomeView from "@/components/home/HomeView";

export const metadata: Metadata = { title: "Dashboard" };

export default async function HomePage() {
  const [meetings, tasks, recordings] = await Promise.all([listMyMeetings(), listMyOpenTasks(), listMyRecordings()]);
  return (
    <HomeView
      meetings={meetings.ok ? meetings.data : []}
      tasks={tasks.ok ? tasks.data : []}
      recordings={recordings.ok ? recordings.data.slice(0, 4) : []}
      failed={!meetings.ok}
    />
  );
}
