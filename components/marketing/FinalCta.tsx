import CtaButtons from "./CtaButtons";
import Reveal from "./Reveal";

/** A confident close, not a second hero -- the same dark island device as the footer that follows it. */
export default function FinalCta() {
  return (
    <section className="surface-dark bg-canvas py-24 text-content sm:py-28">
      <div className="mx-auto max-w-[760px] px-5 text-center sm:px-8">
        <Reveal>
          <p className="text-[13px] font-bold uppercase tracking-[0.14em] text-content-3">Get started</p>
          <h2 className="mt-3 text-[clamp(1.9rem,4vw,2.9rem)] font-bold leading-[1.1] tracking-head">Your next meeting could leave something behind.</h2>
          <p className="mx-auto mt-4 max-w-[36ch] text-[15px] leading-relaxed text-content-2">Free to start. No credit card, no setup call -- just open a room.</p>
          <div className="mt-8 flex justify-center">
            <CtaButtons />
          </div>
        </Reveal>
      </div>
    </section>
  );
}
