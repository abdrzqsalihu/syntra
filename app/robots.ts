import type { MetadataRoute } from "next";

import { siteUrl } from "@/lib/site";

// The public site is open to crawlers; the app behind sign-in and the API are
// not. Meeting links stay fetchable -- link-preview bots (X's honours this
// file) need them for the invitation card -- and are kept out of search by
// their own noindex instead.
export default function robots(): MetadataRoute.Robots {
  const base = siteUrl().toString().replace(/\/$/, "");
  return {
    rules: [
      {
        userAgent: "*",
        allow: ["/", "/pricing", "/sign-up", "/terms", "/privacy"],
        disallow: [
          "/api/",
          "/dashboard",
          "/meetings",
          "/recordings",
          "/personal-room",
          "/settings",
          "/workspaces",
          "/upcoming",
          "/previous",
          "/accept-invite",
          "/sign-in",
          "/admin",
        ],
      },
    ],
    sitemap: `${base}/sitemap.xml`,
  };
}
