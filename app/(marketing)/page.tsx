import type { Metadata } from "next";

import AfterSection from "@/components/marketing/AfterSection";
import CtaButtons from "@/components/marketing/CtaButtons";
import FinalCta from "@/components/marketing/FinalCta";
import Hero from "@/components/marketing/Hero";
import { StepProvider } from "@/components/marketing/ModeContext";
import RoomSection from "@/components/marketing/RoomSection";
import Story from "@/components/marketing/Story";
import WorkspacesSection from "@/components/marketing/WorkspacesSection";

export const metadata: Metadata = {
  title: {
    absolute: "Syntra: video meetings for teams, with notes and tasks built in",
  },
  description:
    "Schedule meetings, talk on video, share your screen and chat. Syntra keeps the notes, decisions and tasks from every call organised for your team.",
};

/*
 * The page reads as one story:
 *   what Syntra is, and one meeting on its clock     (Hero)
 *   one meeting, start to finish, in one window      (Story: pinned on large screens)
 *   the room itself, on its own dark ground          (RoomSection)
 *   what the meeting left, following you home        (AfterSection: the real dashboard)
 *   where meetings live                              (WorkspacesSection: flat bento)
 *   the meeting becomes the work; start your own     (FinalCta)
 * The hero and the story share the sky panel, so the window rises out of the
 * opening rather than starting a new section.
 */
export default function LandingPage() {
  return (
    <div className="px-2 pb-2 pt-[64px] sm:px-4 sm:pb-4 lg:px-6 lg:pt-[76px] 2xl:px-8">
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
        <FinalCta />
      </div>
    </div>
  );
}
