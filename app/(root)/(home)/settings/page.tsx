import type { Metadata } from "next";

import { getMeetingEmailsEnabled } from "@/actions/user-preferences.actions";
import SettingsView from "@/components/settings/SettingsView";

export const metadata: Metadata = { title: "Settings" };

export default async function SettingsPage() {
  const emails = await getMeetingEmailsEnabled().catch(() => true);
  return <SettingsView initialEmails={emails} />;
}
