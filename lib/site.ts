/**
 * What Syntra says about itself to search engines, link previews and the
 * installed app -- one source, worded as the landing page words it.
 */
export const SITE_NAME = "Syntra";
export const SITE_TITLE = "Syntra: video meetings for teams, with notes and tasks built in";
export const SITE_DESCRIPTION =
  "Schedule meetings, talk on video, share your screen and chat. Syntra keeps the notes, decisions and tasks from every call organised for your team.";

/**
 * The public origin, for absolute URLs in metadata (Open Graph images must
 * be absolute). NEXT_PUBLIC_BASE_URL is the app's configured origin; on
 * Vercel the production domain is the fallback; locally, the dev server.
 */
export function siteUrl(): URL {
  const configured = process.env.NEXT_PUBLIC_BASE_URL?.trim();
  if (configured) return new URL(configured.replace(/\/+$/, ""));
  const vercel = process.env.VERCEL_PROJECT_PRODUCTION_URL;
  if (vercel) return new URL(`https://${vercel}`);
  return new URL("http://localhost:3000");
}

export const OG_IMAGE = { url: "/og-image.png", width: 1200, height: 630, alt: "Syntra: video meetings for teams, with notes and tasks built in." };
export const TWITTER_IMAGE = { url: "/twitter-image.png", width: 1200, height: 600, alt: OG_IMAGE.alt };
export const MEETING_IMAGE = { url: "/og-meeting.png", width: 1200, height: 630, alt: "You're invited to a meeting on Syntra." };
