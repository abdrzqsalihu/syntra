"use client";

import { PageError } from "@/components/system/ErrorStates";

/** Errors in any page outside the signed-in shell (landing, auth, joining a meeting). */
export default function Error({ error, retry }: { error: unknown; retry: () => void }) {
  return <PageError error={error} retry={retry} />;
}
