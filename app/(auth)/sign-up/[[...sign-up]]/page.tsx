import type { Metadata } from "next";

import { AuthSignUp } from "@/components/auth/AuthForms";

export const metadata: Metadata = { title: "Create account" };

export default function SignUpPage() {
  return <AuthSignUp />;
}
