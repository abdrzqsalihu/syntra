"use client";

import { Check } from "lucide-react";
import { AnimatePresence, motion, useInView, useMotionValueEvent, useReducedMotion, useScroll, useTransform, type MotionValue } from "motion/react";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";

import { cn } from "@/lib/utils";

import { BrowserWindow } from "./Chrome";
import { STEPS, StepSwitcher, useStep, type StepId } from "./ModeContext";
import { DUR, EASE, NAV_OFFSET, scrollToId } from "./motion";
import MeetingsScreen from "./screens/Meetings";
import RecordScreen, { type RecordTab } from "./screens/Record";
import RoomScreen, { type RoomTab } from "./screens/Room";
import Screen from "./screens/Screen";
import { MEETING } from "./screens/demo";

/**
 * One meeting, start to finish, in one window. On large screens the section
 * pins a stage and scroll becomes the meeting's clock: the schedule sheet
 * fills in and the link goes out; people arrive, chat and talk, and a note
 * and a decision land late in the call; then it ends and the same window
 * shows the meeting's page, tasks first. The window rises
 * out of the hero as you arrive, so the opening and the story are one
 * object. On smaller screens each step stands on its own and plays when it
 * comes into view.
 */

type State = { idx: number; schedule: number; written: number; asking: boolean; joined: boolean; panel: RoomTab; tab: RecordTab };

/** Map overall progress (0-1) to a step and to where that step has got to. */
function derive(p: number): State {
  const scaled = Math.min(2.999, Math.max(0, p) * 3);
  const idx = Math.floor(scaled);
  const s = scaled - idx;
  return {
    idx,
    schedule: idx > 0 ? 4 : s < 0.12 ? 0 : s < 0.32 ? 1 : s < 0.52 ? 2 : s < 0.72 ? 3 : 4,
    asking: idx === 1 && s >= 0.06 && s < 0.26,
    joined: idx > 1 || (idx === 1 && s >= 0.26),
    written: idx > 1 ? 3 : idx < 1 ? 0 : s < 0.6 ? 0 : s < 0.74 ? 1 : s < 0.86 ? 2 : 3,
    // the side panel follows the call: who's here, then the chat, then the notes
    panel: idx !== 1 ? "people" : s < 0.3 ? "people" : s < 0.6 ? "chat" : "notes",
    tab: idx < 2 ? "tasks" : s < 0.4 ? "tasks" : s < 0.7 ? "decisions" : "notes",
  };
}

const same = (a: State, b: State) => a.idx === b.idx && a.schedule === b.schedule && a.written === b.written && a.asking === b.asking && a.joined === b.joined && a.panel === b.panel && a.tab === b.tab;

const COPY: Record<StepId, { title: string; body: string; beats: string[]; url: string }> = {
  schedule: {
    title: "Schedule it in a few clicks.",
    body: "Pick a time and invite people. Everyone gets the same link and a reminder before it starts. Need to talk right now? Start an instant meeting instead.",
    beats: ["Open the schedule form", "Choose a day and time", "Send the link"],
    url: "syntra.app/meetings",
  },
  meet: {
    title: "Talk, share and take notes.",
    body: "Let people in from the waiting room, share your screen, and chat on the side. When something is agreed, write it down as a decision right there.",
    beats: ["Let Sam in from the waiting room", "Chat during the call", "Write down a decision"],
    url: `syntra.app/meeting/${MEETING.code}`,
  },
  keep: {
    title: "Everyone knows what to do next.",
    body: "Every meeting gets its own page with the tasks, decisions and notes from the call, plus the recording if you made one. Missed the call? It's all there.",
    beats: ["Tasks, each with an owner and a due date", "Decisions, numbered", "Notes, with who wrote them"],
    url: `syntra.app/meetings/${MEETING.code}`,
  },
};

/** Which beats of a step have happened yet. */
function beatsDone(id: StepId, st: State, tab: RecordTab): boolean[] {
  if (id === "schedule") return [st.schedule >= 1, st.schedule >= 3, st.schedule >= 4];
  if (id === "meet") return [st.joined, st.panel === "chat" || st.panel === "notes", st.written >= 2];
  return [true, tab === "decisions" || tab === "notes", tab === "notes"];
}

function useMediaQuery(q: string) {
  return useSyncExternalStore(
    (cb) => {
      const m = window.matchMedia(q);
      m.addEventListener("change", cb);
      return () => m.removeEventListener("change", cb);
    },
    () => window.matchMedia(q).matches,
    () => false
  );
}

export default function Story() {
  const desktop = useMediaQuery("(min-width: 1024px)");
  return desktop ? <Pinned /> : <Stacked />;
}

/* ———————————————— large screens: one pinned stage ———————————————— */

function Pinned() {
  const ref = useRef<HTMLElement>(null);
  const reduce = useReducedMotion();
  const { setStep, setDocked, docked, register } = useStep();
  const { scrollYProgress: p } = useScroll({ target: ref, offset: ["start start", "end end"] });
  const { scrollYProgress: enter } = useScroll({ target: ref, offset: ["start end", "start start"] });

  const scale = useTransform(enter, [0, 1], reduce ? [1, 1] : [0.88, 1]);
  const textOpacity = useTransform(enter, [0.5, 0.95], reduce ? [1, 1] : [0, 1]);
  const textY = useTransform(enter, [0.5, 0.95], reduce ? [0, 0] : [28, 0]);

  const [st, setSt] = useState<State>(() => derive(0));
  const [arrived, setArrived] = useState(false);
  const [tabOverride, setTabOverride] = useState<RecordTab | null>(null);

  useMotionValueEvent(p, "change", (v) => {
    const next = derive(v);
    setSt((prev) => (same(prev, next) ? prev : next));
  });
  useMotionValueEvent(enter, "change", (v) => {
    setArrived(v > 0.6);
    setDocked(v >= 0.985);
  });

  useEffect(() => setStep(arrived ? STEPS[st.idx].id : null), [arrived, st.idx, setStep]);
  useEffect(() => setTabOverride(null), [st.idx, st.tab]);
  useEffect(() => () => (setDocked(false), setStep(null)), [setDocked, setStep]);

  // The switchers jump straight to the middle of a step.
  useEffect(() => {
    register((id) => {
      const el = ref.current;
      if (!el) return;
      const i = STEPS.findIndex((s) => s.id === id);
      const top = el.getBoundingClientRect().top + window.scrollY;
      const span = el.offsetHeight - window.innerHeight;
      window.scrollTo({ top: top + span * ((i + 0.55) / 3), behavior: reduce ? "auto" : "smooth" });
    });
  }, [register, reduce]);

  const id = STEPS[st.idx].id;
  const tab = tabOverride ?? st.tab;

  return (
    <section id="lifecycle" ref={ref} className="relative -mt-40" style={{ height: "calc(100vh + 240vh)" }} aria-label="A meeting, from start to finish">
      {/* the stage pins; its empty top lets clicks through to the hero it rises out of */}
      <div className="pointer-events-none sticky top-0 flex h-screen flex-col px-6 pb-6 xl:px-10" style={{ paddingTop: NAV_OFFSET - 8 }}>
        <div className="pointer-events-auto flex h-12 shrink-0 items-center justify-center">{docked && <StepSwitcher where="rail" />}</div>

        <div className="mx-auto mt-4 grid min-h-0 w-full max-w-[1440px] flex-1 grid-cols-[minmax(0,340px)_minmax(0,1fr)] gap-10 xl:grid-cols-[minmax(0,380px)_minmax(0,1fr)] xl:gap-16 2xl:max-w-[1560px]">
          {/* the words */}
          <motion.div style={{ opacity: textOpacity, y: textY }} className="pointer-events-auto flex flex-col justify-center">
            <Progress p={p} />
            <AnimatePresence mode="wait" initial={false}>
              <motion.div
                key={id}
                initial={reduce ? false : { opacity: 0, y: 14 }}
                animate={{ opacity: 1, y: 0 }}
                exit={reduce ? undefined : { opacity: 0, y: -10 }}
                transition={{ duration: DUR.swap, ease: EASE.out }}
              >
                <p className="mt-8 flex items-baseline gap-2.5 text-[13px] font-medium text-content-2">
                  <span className="mk-meta text-content-3">{String(st.idx + 1).padStart(2, "0")}</span>
                  {STEPS[st.idx].label}
                </p>
                <h2 className="mk-h2 mt-3 text-content">{COPY[id].title}</h2>
                <p className="mk-lead mt-5">{COPY[id].body}</p>
                <Beats labels={COPY[id].beats} done={beatsDone(id, st, tab)} />
              </motion.div>
            </AnimatePresence>
          </motion.div>

          {/* the window */}
          <motion.div style={{ scale, transformOrigin: "50% 0%" }} data-cursor={st.idx === 2 ? "Open a tab" : "Scroll to play"} className="pointer-events-auto flex min-h-0 items-center">
            {/* a browser window's proportions, not the viewport's: the screens inside keep
                their real density instead of stretching to fill a tall frame */}
            <BrowserWindow url={<Url text={COPY[id].url} />} className="flex aspect-[10/7] max-h-full w-full flex-col">
              <div className="relative min-h-0 flex-1 overflow-hidden bg-canvas">
                <Layer on={st.idx === 0}>
                  <Screen design={1120} fill>{(c) => <MeetingsScreen step={st.schedule} compact={c} fill />}</Screen>
                </Layer>
                <Layer on={st.idx === 1} studio>
                  <Screen design={1280} fill>{(c) => <RoomScreen compact={c} written={st.written} asking={st.asking} joined={st.joined} tab={st.panel} live={st.idx === 1} fill />}</Screen>
                </Layer>
                <Layer on={st.idx === 2}>
                  <Screen design={1200} fill>{(c) => <RecordScreen compact={c} tab={tab} onTab={setTabOverride} interactive={st.idx === 2} fill />}</Screen>
                </Layer>
              </div>
            </BrowserWindow>
          </motion.div>
        </div>
      </div>
    </section>
  );
}

/** Each screen stays mounted (and keeps its state); only the active one is shown. */
function Layer({ on, studio, children }: { on: boolean; studio?: boolean; children: React.ReactNode }) {
  return (
    <div
      className={cn("absolute inset-0 transition-[opacity,transform,visibility] duration-500", studio && "surface-studio bg-canvas", on ? "visible scale-100 opacity-100" : "invisible scale-[0.985] opacity-0")}
      style={{ transitionTimingFunction: "cubic-bezier(0.16,1,0.3,1)" }}
      aria-hidden={!on}
    >
      {children}
    </div>
  );
}

function Url({ text }: { text: string }) {
  return (
    <AnimatePresence mode="popLayout" initial={false}>
      <motion.span
        key={text}
        initial={{ opacity: 0, y: 6 }}
        animate={{ opacity: 1, y: 0 }}
        exit={{ opacity: 0, y: -6 }}
        transition={{ duration: DUR.swap, ease: EASE.out }}
        className="block truncate"
      >
        {text}
      </motion.span>
    </AnimatePresence>
  );
}

/** Three segments, one per step, each filling with the scroll. */
function Progress({ p }: { p: MotionValue<number> }) {
  return (
    <div className="flex gap-1.5" aria-hidden>
      {[0, 1, 2].map((i) => (
        <Segment key={i} p={p} i={i} />
      ))}
    </div>
  );
}

function Segment({ p, i }: { p: MotionValue<number>; i: number }) {
  const scaleX = useTransform(p, (v) => Math.min(1, Math.max(0, v * 3 - i)));
  return (
    <span className="h-[3px] flex-1 overflow-hidden rounded-full bg-[rgb(var(--mk-line)/0.1)]">
      <motion.span className="block h-full origin-left rounded-full bg-brand" style={{ scaleX }} />
    </span>
  );
}

function Beats({ labels, done }: { labels: string[]; done: boolean[] }) {
  return (
    <ol className="mt-8 flex flex-col gap-3">
      {labels.map((l, i) => (
        <li key={l} className={cn("flex items-center gap-3 text-[15px] transition-colors duration-500", done[i] ? "text-content" : "text-content-3")}>
          <span
            className={cn(
              "grid h-6 w-6 shrink-0 place-items-center rounded-full ring-1 ring-inset transition-[background-color,box-shadow,color] duration-500",
              done[i] ? "bg-brand text-white ring-brand" : "text-transparent ring-[rgb(var(--mk-line)/0.15)]"
            )}
          >
            <Check className="h-3 w-3" />
          </span>
          {l}
        </li>
      ))}
    </ol>
  );
}

/* ———————————————— smaller screens: steps that play on arrival ———————————————— */

function Stacked() {
  const { setStep, setDocked, docked, register } = useStep();
  const top = useRef<HTMLDivElement>(null);

  useEffect(() => {
    register((id) => scrollToId(`step-${id}`));
  }, [register]);

  // The rail rides along while you're among the steps.
  useEffect(() => {
    const el = top.current;
    if (!el) return;
    const io = new IntersectionObserver(([e]) => setDocked(!e.isIntersecting && e.boundingClientRect.top < 0), { rootMargin: `-${NAV_OFFSET}px 0px 0px 0px` });
    io.observe(el);
    const steps = new IntersectionObserver(
      (entries) => {
        const hit = entries.find((x) => x.isIntersecting);
        if (hit) setStep(hit.target.id.replace("step-", "") as StepId);
      },
      { rootMargin: "-45% 0px -45% 0px" }
    );
    STEPS.forEach((s) => {
      const n = document.getElementById(`step-${s.id}`);
      if (n) steps.observe(n);
    });
    return () => (io.disconnect(), steps.disconnect(), setDocked(false), setStep(null));
  }, [setDocked, setStep]);

  return (
    <section id="lifecycle" className="relative px-3 pb-20 pt-6 sm:px-6" aria-label="A meeting, from start to finish">
      <div ref={top} aria-hidden className="h-px" />
      <div className="pointer-events-none sticky z-30 flex h-12 justify-center" style={{ top: NAV_OFFSET - 20 }}>
        {docked && <StepSwitcher where="rail" className="pointer-events-auto" />}
      </div>
      <div className="mx-auto mt-2 flex max-w-[760px] flex-col gap-20 sm:gap-24">
        {STEPS.map((s, i) => (
          <StackedStep key={s.id} id={s.id} index={i} />
        ))}
      </div>
    </section>
  );
}

function StackedStep({ id, index }: { id: StepId; index: number }) {
  const ref = useRef<HTMLDivElement>(null);
  const inView = useInView(ref, { amount: 0.45 });
  const reduce = useReducedMotion();
  const [beat, setBeat] = useState(0);
  const [tab, setTab] = useState<RecordTab>("tasks");

  // Play the step once it's properly on screen.
  useEffect(() => {
    if (reduce) return setBeat(4);
    if (!inView || beat >= 4) return;
    const t = setTimeout(() => setBeat((b) => b + 1), beat === 0 ? 600 : 1300);
    return () => clearTimeout(t);
  }, [inView, beat, reduce]);

  const st: State = {
    idx: index,
    schedule: beat,
    asking: id === "meet" && beat === 1,
    joined: id !== "meet" || beat >= 2,
    written: id === "meet" ? Math.max(0, beat - 2) * 2 : 3,
    panel: id !== "meet" || beat < 2 ? "people" : beat < 3 ? "chat" : "notes",
    tab,
  };

  return (
    <article id={`step-${id}`} ref={ref} className="scroll-mt-32">
      <p className="flex items-baseline gap-2.5 text-[13px] font-medium text-content-2">
        <span className="mk-meta text-content-3">{String(index + 1).padStart(2, "0")}</span>
        {STEPS[index].label}
      </p>
      <h2 className="mk-h2 mt-3 text-content">{COPY[id].title}</h2>
      <p className="mk-lead mt-4 max-w-[52ch]">{COPY[id].body}</p>
      <Beats labels={COPY[id].beats} done={beatsDone(id, st, tab)} />
      <div className="mt-8">
        <BrowserWindow url={COPY[id].url}>
          {id === "schedule" && <Screen design={1120}>{(c) => <MeetingsScreen step={beat} compact={c} />}</Screen>}
          {id === "meet" && (
            <div className="surface-studio bg-canvas">
              <Screen design={1280}>{(c) => <RoomScreen compact={c} written={st.written} asking={st.asking} joined={st.joined} tab={st.panel} live={inView} />}</Screen>
            </div>
          )}
          {id === "keep" && <Screen design={1200}>{(c) => <RecordScreen compact={c} tab={tab} onTab={setTab} />}</Screen>}
        </BrowserWindow>
      </div>
    </article>
  );
}
