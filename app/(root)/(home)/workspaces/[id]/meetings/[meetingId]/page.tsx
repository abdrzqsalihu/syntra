import { redirect } from "next/navigation";

/** Records live at one address now, whichever workspace they belong to. */
export default async function LegacyWorkspaceMeetingPage({ params }: { params: Promise<{ id: string; meetingId: string }> }) {
  const { meetingId } = await params;
  redirect(`/meetings/${meetingId}`);
}
