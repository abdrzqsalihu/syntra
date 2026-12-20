import type { Metadata } from "next";
import { Suspense } from "react";

import AcceptInviteClient from "@/components/auth/AcceptInviteClient";
import Loader from "@/components/Loader";

export const metadata: Metadata = { title: "Accept invitation", robots: { index: false, follow: false } };

export default function AcceptInvitePage() {
  return (
    <Suspense fallback={<Loader />}>
      <AcceptInviteClient />
    </Suspense>
  );
}
