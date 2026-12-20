import type { MetadataRoute } from "next";

import { siteUrl } from "@/lib/site";

// Only the pages meant to be found: the site, and creating an account.
export default function sitemap(): MetadataRoute.Sitemap {
  const base = siteUrl().toString().replace(/\/$/, "");
  return [
    { url: `${base}/`, changeFrequency: "monthly", priority: 1 },
    { url: `${base}/sign-up`, changeFrequency: "yearly", priority: 0.5 },
  ];
}
