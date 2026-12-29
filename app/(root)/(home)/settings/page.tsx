import type { Metadata } from "next";
import { Suspense } from "react";

import { getMeetingEmailsEnabled } from "@/actions/user-preferences.actions";
import SettingsView from "@/components/settings/SettingsView";

export const metadata: Metadata = { title: "Settings" };

export default async function SettingsPage() {
  const emails = await getMeetingEmailsEnabled().catch(() => true);
  // Suspense: the calendar panel reads ?calendar= from the OAuth redirect.
  return (
    <Suspense>
      <SettingsView initialEmails={emails} />
    </Suspense>
  );
}
