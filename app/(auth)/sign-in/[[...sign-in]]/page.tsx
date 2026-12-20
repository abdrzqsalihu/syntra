import type { Metadata } from "next";

import { AuthSignIn } from "@/components/auth/AuthForms";

export const metadata: Metadata = { title: "Sign in" };

export default function SignInPage() {
  return <AuthSignIn />;
}
