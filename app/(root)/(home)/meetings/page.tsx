import type { Metadata } from "next";

import { listMyMeetings } from "@/actions/library.actions";
import MeetingsLedger from "@/components/meetings/MeetingsLedger";

export const metadata: Metadata = { title: "Meetings" };

export default async function MeetingsPage({ searchParams }: { searchParams: Promise<{ view?: string; in?: string }> }) {
  const sp = await searchParams;
  const res = await listMyMeetings();
  return (
    <MeetingsLedger
      meetings={res.ok ? res.data : []}
      failed={!res.ok}
      initialView={sp.view === "past" ? "past" : "upcoming"}
      initialWhere={sp.in ?? null}
    />
  );
}
