"use client";

import { ShellError } from "@/components/system/ErrorStates";

/** Errors in a signed-in page: shown inside the shell so navigation stays usable. */
export default function Error({ error, retry }: { error: unknown; retry: () => void }) {
  return <ShellError error={error} retry={retry} />;
}
