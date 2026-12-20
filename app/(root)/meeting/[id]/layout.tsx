import type { Metadata } from "next";
import type { ReactNode } from "react";

import { MEETING_IMAGE } from "@/lib/site";

// What a meeting link shows when it's pasted into WhatsApp, Slack, LinkedIn
// and the rest: an invitation, not the marketing line. Deliberately generic --
// the meeting's title and host stay behind the link, for the people it was
// sent to. Never indexed.
export const metadata: Metadata = {
  title: "Join a meeting",
  description: "You're invited to a meeting on Syntra. Open the link to join from your browser. You don't need an account.",
  robots: { index: false, follow: false },
  openGraph: {
    type: "website",
    title: "You're invited to a meeting on Syntra",
    description: "Open the link to join from your browser. You don't need an account.",
    images: [MEETING_IMAGE],
  },
  twitter: {
    card: "summary_large_image",
    title: "You're invited to a meeting on Syntra",
    description: "Open the link to join from your browser. You don't need an account.",
    images: [MEETING_IMAGE],
  },
};

export default function MeetingLayout({ children }: { children: ReactNode }) {
  return children;
}
