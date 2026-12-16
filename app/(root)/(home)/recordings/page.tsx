import type { Metadata } from "next";

import { listMyRecordings } from "@/actions/library.actions";
import ContactSheet from "@/components/recordings/ContactSheet";

export const metadata: Metadata = { title: "Recordings" };

export default async function RecordingsPage() {
  const res = await listMyRecordings();
  return <ContactSheet recordings={res.ok ? res.data : []} failed={!res.ok} />;
}
