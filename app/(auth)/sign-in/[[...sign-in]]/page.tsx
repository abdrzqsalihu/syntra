import type { Metadata } from "next";

import { AuthSignIn } from "@/components/auth/AuthForms";

export const metadata: Metadata = {
  title: "Sign in",
  description: "Sign in to Syntra to get to your meetings, notes and tasks.",
  alternates: { canonical: "/sign-in" },
  // Useful to people, not to search results.
  robots: { index: false, follow: true },
};

export default function SignInPage() {
  return <AuthSignIn />;
}
