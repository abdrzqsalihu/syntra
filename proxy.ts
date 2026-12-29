import { clerkMiddleware, createRouteMatcher } from "@clerk/nextjs/server";

// Everything is protected unless listed here.
// /meeting is public so an account-free guest can open the link at all --
// lib/meetingAccess.ts and the guest token (lib/guestSession.ts) are what
// actually gate joining, not this middleware.
// /api/webhooks is public because Stream calls it directly, with no Clerk
// session -- HMAC signature verification (lib/stream-webhook.ts) is what
// actually gates it. Fixed here: it was previously blocked by auth.protect(),
// which would have rejected every real webhook delivery in production.
// /accept-invite is public because Clerk's own ticket flow (consumed there)
// is what authenticates the invitee -- they may not have a Clerk session yet
// when they land on it, same reasoning as /sign-in and /sign-up.
// /api/cron is public for the same reason as /api/webhooks: its caller (a
// scheduler, not a browser) has no Clerk session -- the route's own bearer
// secret check (CRON_SECRET) is what actually gates it.
const isPublicRoute = createRouteMatcher([
  "/",
  "/sign-in(.*)",
  "/sign-up(.*)",
  "/accept-invite(.*)",
  "/terms",
  "/privacy",
  "/pricing",
  "/manifest.json",
  // Crawlers fetch these without a session.
  "/robots.txt",
  "/sitemap.xml",
  // Exactly the room (/meeting/<id>) -- not /meetings, the signed-in ledger and records.
  "/meeting",
  "/meeting/(.*)",
  "/api/webhooks(.*)",
  "/api/cron(.*)",
  "/api/health",
  // Browser error reports, which can come from signed-out pages. The route
  // validates, size-caps and rate-limits them, and only writes to the log.
  "/api/monitoring/client-error",
]);

export default clerkMiddleware(async (auth, req) => {
  if (!isPublicRoute(req)) await auth.protect();
});

export const config = {
  matcher: [
    // Skip Next.js internals and all static files, unless found in search params
    "/((?!_next|[^?]*\\.(?:html?|css|js(?!on)|jpe?g|webp|png|gif|svg|ttf|woff2?|ico|csv|docx?|xlsx?|zip|webmanifest)).*)",
    // Always run for API routes
    "/(api|trpc)(.*)",
  ],
};
