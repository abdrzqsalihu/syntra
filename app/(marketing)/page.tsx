import type { Metadata } from "next";

import AfterSection from "@/components/marketing/AfterSection";
import CtaButtons from "@/components/marketing/CtaButtons";
import FinalCta from "@/components/marketing/FinalCta";
import Hero from "@/components/marketing/Hero";
import PricingSection from "@/components/marketing/PricingSection";
import { StepProvider } from "@/components/marketing/ModeContext";
import RoomSection from "@/components/marketing/RoomSection";
import Story from "@/components/marketing/Story";
import WorkspacesSection from "@/components/marketing/WorkspacesSection";
import { OG_IMAGE, SITE_DESCRIPTION, SITE_NAME, SITE_TITLE, TWITTER_IMAGE, siteUrl } from "@/lib/site";

export const metadata: Metadata = {
  title: { absolute: SITE_TITLE },
  description: SITE_DESCRIPTION,
  alternates: { canonical: "/" },
  openGraph: { type: "website", url: "/", siteName: SITE_NAME, title: SITE_TITLE, description: SITE_DESCRIPTION, images: [OG_IMAGE] },
  twitter: { card: "summary_large_image", title: SITE_TITLE, description: SITE_DESCRIPTION, images: [TWITTER_IMAGE] },
};

// Structured data: what Syntra is, for search engines. No ratings, prices or
// claims the product can't back -- just the app and who makes it.
function jsonLd() {
  const url = siteUrl().toString().replace(/\/$/, "");
  return {
    "@context": "https://schema.org",
    "@graph": [
      { "@type": "Organization", "@id": `${url}/#organization`, name: SITE_NAME, url, logo: `${url}/icon-512x512.png` },
      { "@type": "WebSite", "@id": `${url}/#website`, name: SITE_NAME, url, publisher: { "@id": `${url}/#organization` } },
      {
        "@type": "WebApplication",
        name: SITE_NAME,
        url,
        description: SITE_DESCRIPTION,
        applicationCategory: "BusinessApplication",
        operatingSystem: "Web browser",
        publisher: { "@id": `${url}/#organization` },
      },
    ],
  };
}

/*
 * The page reads as one story:
 *   what Syntra is, and one meeting on its clock     (Hero)
 *   one meeting, start to finish, in one window      (Story: pinned on large screens)
 *   the room itself, on its own dark ground          (RoomSection)
 *   what the meeting left, following you home        (AfterSection: the real dashboard)
 *   where meetings live                              (WorkspacesSection: flat bento)
 *   what it costs, from the enforced plan config     (PricingSection)
 *   the meeting becomes the work; start your own     (FinalCta)
 * The hero and the story share the sky panel, so the window rises out of the
 * opening rather than starting a new section.
 */
export default function LandingPage() {
  return (
    <div className="px-2 pb-2 pt-[64px] sm:px-4 sm:pb-4 lg:px-6 lg:pt-[76px] 2xl:px-8">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd()) }} />
      <div className="mk-grain rounded-[24px] bg-[rgb(var(--mk-frame))] ring-1 ring-[rgb(var(--mk-line)/0.05)] lg:rounded-[28px]">
        <div className="mk-grain rounded-[24px] rounded-b-[32px] bg-[rgb(var(--mk-panel))] lg:rounded-[28px] lg:rounded-b-[40px]">
          <StepProvider>
            <Hero cta={<CtaButtons secondary={{ href: "#lifecycle", label: "See how it works", down: true }} />} />
            <Story />
          </StepProvider>
        </div>

        <div className="pt-3 sm:pt-4 lg:pt-6">
          <RoomSection />
        </div>
        <AfterSection />
        <div aria-hidden className="mx-5 h-px bg-[rgb(var(--mk-line)/0.08)] sm:mx-8 xl:mx-auto xl:max-w-[1320px] 2xl:max-w-[1440px]" />
        <WorkspacesSection />
        <div aria-hidden className="mx-5 h-px bg-[rgb(var(--mk-line)/0.08)] sm:mx-8 xl:mx-auto xl:max-w-[1320px] 2xl:max-w-[1440px]" />
        <PricingSection />
        <FinalCta />
      </div>
    </div>
  );
}
