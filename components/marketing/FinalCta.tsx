import CtaButtons from "./CtaButtons";
import MeetingFlow from "./MeetingFlow";
import ProximityWeight from "./ProximityWeight";

/**
 * The close. The sky the page opened under returns, rising from the bottom
 * edge of the frame. First the route one meeting takes -- scheduled,
 * invited, the call, decisions, tasks, the workspace -- drawn as you arrive;
 * then the invitation, which is about starting, not a second slogan: your
 * next meeting, run here. It hands over to the footer
 * instead of ending on a box.
 */
export default function FinalCta() {
  return (
    <section id="start" className="relative isolate scroll-mt-24 overflow-hidden rounded-b-[24px] px-5 pb-20 pt-20 sm:pb-28 sm:pt-24 lg:rounded-b-[28px] lg:pb-32 lg:pt-28">
      <div aria-hidden className="pointer-events-none absolute inset-0 -z-10">
        <div className="mk-sky absolute inset-0 rotate-180" />
        <div className="mk-mist absolute -left-[10%] bottom-0 h-[120%] w-[120%] rotate-180" />
        <div className="mk-sun absolute bottom-[-38%] left-1/2 aspect-square w-[80%] -translate-x-1/2" />
        <div className="absolute inset-x-0 top-0 h-[45%] bg-gradient-to-b from-[rgb(var(--mk-frame))] to-transparent" />
      </div>

      <MeetingFlow />

      <div className="relative mx-auto mt-12 flex max-w-[1000px] flex-col items-center text-center sm:mt-16">
        <h2 className="flex w-full flex-col items-center text-[clamp(1.9rem,8.6vw,2.4rem)] leading-[1.04] tracking-[-0.042em] sm:text-[clamp(2.4rem,5.4vw,5rem)] sm:leading-[0.98] sm:tracking-[-0.05em]">
          <ProximityWeight text="Have a meeting coming up?" className="font-light text-content-2" />
          <span className="max-w-full text-balance font-semibold text-content">Run it on Syntra.</span>
        </h2>
        <p className="mk-lead mt-5 max-w-[500px] text-balance sm:mt-7">
          Create an account, schedule your first meeting or start one right away, and invite your team. It takes a few clicks.
        </p>
        <div className="mt-7 w-full sm:mt-9 sm:w-auto">
          <CtaButtons secondary={{ href: "/sign-in", label: "Log in" }} />
        </div>
      </div>
    </section>
  );
}
