import type { Metadata } from "next";

import PricingSection from "@/components/marketing/PricingSection";
import { SITE_NAME } from "@/lib/site";

export const metadata: Metadata = {
  title: "Pricing",
  description: `${SITE_NAME} plans: Free, Pro and Team. Monthly or yearly, with the limits each plan includes.`,
  alternates: { canonical: "/pricing" },
};

export default function PricingPage() {
  return (
    <div className="px-2 pb-2 pt-[64px] sm:px-4 sm:pb-4 lg:px-6 lg:pt-[76px] 2xl:px-8">
      <div className="mk-grain rounded-[24px] bg-[rgb(var(--mk-frame))] ring-1 ring-[rgb(var(--mk-line)/0.05)] lg:rounded-[28px]">
        <PricingSection headingLevel={1} />
      </div>
    </div>
  );
}
