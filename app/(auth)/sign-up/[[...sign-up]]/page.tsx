import type { Metadata } from "next";

import { AuthSignUp } from "@/components/auth/AuthForms";
import { OG_IMAGE, SITE_NAME, TWITTER_IMAGE } from "@/lib/site";

export const metadata: Metadata = {
  title: "Create account",
  description: "Create a Syntra account to schedule meetings, meet on video and keep your team's notes, decisions and tasks in one place.",
  alternates: { canonical: "/sign-up" },
  // complete objects: Next replaces the parent's openGraph/twitter rather than merging them
  openGraph: { type: "website", siteName: SITE_NAME, url: "/sign-up", title: "Create your Syntra account", description: "Schedule meetings, meet on video and keep your team's notes, decisions and tasks in one place.", images: [OG_IMAGE] },
  twitter: { card: "summary_large_image", title: "Create your Syntra account", description: "Schedule meetings, meet on video and keep your team's notes, decisions and tasks in one place.", images: [TWITTER_IMAGE] },
};

export default function SignUpPage() {
  return <AuthSignUp />;
}
