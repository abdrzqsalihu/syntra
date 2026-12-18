import type { Metadata } from "next";
import CtaButtons from "@/components/marketing/CtaButtons";
import FinalCta from "@/components/marketing/FinalCta";
import Hero from "@/components/marketing/Hero";
import HowItWorks from "@/components/marketing/HowItWorks";
import Room from "@/components/marketing/Room";
import Stage from "@/components/marketing/Stage";
import Statement from "@/components/marketing/Statement";

export const metadata: Metadata = {
  title: {
    absolute: "Syntra: meetings that leave something behind",
  },
  description:
    "Start an instant meeting, schedule one for later, and walk away with a recording, the decisions you made, and the follow-ups to prove it.",
};

export default function LandingPage() {
  return (
    <>
      <Hero cta={<CtaButtons />} />
      <Statement />
      <Stage />
      <Room />
      <HowItWorks />
      <FinalCta />
    </>
  );
}
