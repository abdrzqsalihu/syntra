import type { Instrumentation } from "next";

import { reportError } from "@/lib/monitoring";

/** Every server-side error Next.js captures (pages, route handlers, server actions, proxy). */
export const onRequestError: Instrumentation.onRequestError = async (err, request, context) => {
  const digest = typeof err === "object" && err !== null && "digest" in err ? String((err as { digest: unknown }).digest) : undefined;
  await reportError(err, {
    source: "server",
    // Path without the query string: queries can carry codes or tokens.
    path: request.path.split("?")[0],
    method: request.method,
    routePath: context.routePath,
    routeType: context.routeType,
    digest,
  });
};
