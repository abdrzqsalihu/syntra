import Reveal from "./Reveal";
import { DecisionsScene, RecordingsScene, SchedulingScene, TasksScene, VideoMeetingsScene, WorkspacesScene } from "./StageScenes";

/**
 * Every core capability, in one bento grid -- but not six identical cards:
 * one large, interface-heavy module, two stacked compact ones beside it,
 * and three equal compact modules below. Proportion itself carries the
 * hierarchy between "this is the product" and "this is what it also does".
 */
export default function Stage() {
  return (
    <section id="capabilities" className="border-b border-hairline bg-canvas py-20 sm:py-24">
      <div className="mx-auto max-w-[1320px] px-5 sm:px-8">
        <Reveal>
          <p className="text-[13px] font-bold uppercase tracking-[0.14em] text-content-3">Capabilities</p>
          <h2 className="mt-2 max-w-[28ch] text-[clamp(1.6rem,2.8vw,2.3rem)] font-bold leading-[1.2] tracking-head text-content">Everything a meeting needs to earn its place on the calendar.</h2>
        </Reveal>

        <div className="mt-10 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-6">
          <Reveal className="sm:col-span-2 lg:col-span-4">
            <VideoMeetingsScene />
          </Reveal>

          <div className="flex flex-col gap-4 sm:col-span-2 lg:col-span-2">
            <Reveal delay={0.05}>
              <SchedulingScene />
            </Reveal>
            <Reveal delay={0.1}>
              <RecordingsScene />
            </Reveal>
          </div>

          <Reveal delay={0.05} className="lg:col-span-2">
            <DecisionsScene />
          </Reveal>
          <Reveal delay={0.1} className="lg:col-span-2">
            <TasksScene />
          </Reveal>
          <Reveal delay={0.15} className="sm:col-span-2 lg:col-span-2">
            <WorkspacesScene />
          </Reveal>
        </div>
      </div>
    </section>
  );
}
