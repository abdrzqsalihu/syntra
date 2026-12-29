"use client";

import { ArrowRight, ArrowUpRight, CalendarClock, Check, Copy, ListTodo, Mail, MessageSquare, Plus } from "lucide-react";
import { motion, useReducedMotion } from "motion/react";
import { useState, type ReactNode } from "react";

import { Kbd, WorkspaceGlyph } from "@/components/ui/bits";
import { cn } from "@/lib/utils";

import { SectionHead } from "./Chrome";
import Reveal from "./Reveal";
import Screen from "./screens/Screen";
import WorkspaceScreen, { type WorkspaceView } from "./screens/Workspace";
import { WORKSPACES, type WorkspaceName } from "./screens/demo";

const NAMES = Object.keys(WORKSPACES) as WorkspaceName[];

const NOTIFICATIONS = [
  { icon: CalendarClock, title: "Weekly planning starts in 10 minutes", meta: "Acme Product · reminder" },
  { icon: ListTodo, title: "You were assigned “Update the onboarding checklist”", meta: "Design review · task" },
  { icon: MessageSquare, title: "2 new messages in Design review", meta: "Acme Product · chat" },
  { icon: Mail, title: "Priya invited you to Design Team", meta: "Invitation" },
];

/** A flat cell: a hairline edge and a quiet surface, not a card floating over the page. */
function Cell({ className, title, body, children }: { className?: string; title: string; body: ReactNode; children: ReactNode }) {
  return (
    <div className={cn("flex flex-col overflow-hidden rounded-[20px] border border-[rgb(var(--mk-line)/0.09)] bg-[rgb(var(--mk-card))] p-5 sm:p-7", className)}>
      <h3 className="mk-h3 text-content">{title}</h3>
      <p className="mk-body mt-1.5 max-w-[46ch]">{body}</p>
      <div className="mt-6 flex flex-1 flex-col justify-end">{children}</div>
    </div>
  );
}

/**
 * Where meetings live, as a set of flat cells that each do one real thing:
 * the workspace itself (overview and members, with a working invite form),
 * the "Working in" switcher that changes it, the keyboard shortcuts, your
 * permanent room, and the notifications that keep you in the loop.
 */
export default function WorkspacesSection() {
  const [ws, setWs] = useState<WorkspaceName>("Acme Product");
  const [view, setView] = useState<WorkspaceView>("overview");
  const [read, setRead] = useState<Record<number, boolean>>({});
  const reduce = useReducedMotion();
  const unread = NOTIFICATIONS.length - Object.values(read).filter(Boolean).length;

  return (
    <section id="workspaces" className="scroll-mt-24 px-5 pb-20 pt-16 sm:pb-24 sm:pt-20 lg:pb-32 lg:pt-28">
      <div className="mx-auto max-w-[1320px] 2xl:max-w-[1440px]">
        <Reveal>
          <SectionHead statement="Keep each team's meetings separate." continuation="Personal calls stay personal, and every team gets a workspace of its own." />
        </Reveal>

        {/* two columns that settle to one height: the shorter side shares the
            extra space between its cells instead of one cell holding it all */}
        <div className="mt-8 grid grid-cols-1 gap-3 sm:mt-10 sm:gap-4 lg:mt-12 xl:grid-cols-12">
          <div className="flex min-w-0 flex-col gap-3 sm:gap-4 xl:col-span-8">
          {/* the workspace itself */}
          <Reveal>
            <div className="flex h-full flex-col overflow-hidden rounded-[20px] border border-[rgb(var(--mk-line)/0.09)] bg-[rgb(var(--mk-card))]">
              <div className="flex flex-wrap items-end justify-between gap-3 p-5 sm:p-7">
                <div>
                  <h3 className="mk-h3 text-content">{ws}</h3>
                  <p className="mk-body mt-1.5">The team&apos;s meetings, decisions and people. Try inviting someone.</p>
                </div>
              </div>
              <div data-cursor="Try it" className="flex-1 overflow-hidden border-t border-[rgb(var(--mk-line)/0.07)] bg-canvas sm:mx-3 sm:mb-3 sm:rounded-[18px] sm:border">
                <Screen design={1100}>{(c) => <WorkspaceScreen workspace={ws} view={view} onView={setView} compact={c} />}</Screen>
              </div>
            </div>
          </Reveal>

          {/* notifications */}
          <Reveal delay={0.05} className="flex flex-col xl:flex-auto">
            <div className="flex flex-1 flex-col overflow-hidden rounded-[20px] border border-[rgb(var(--mk-line)/0.09)] bg-[rgb(var(--mk-card))] p-5 sm:p-7">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h3 className="mk-h3 flex items-center gap-2.5 text-content">
                    Notifications
                    <span className={cn("grid h-6 min-w-6 place-items-center rounded-full px-1.5 text-[12px] font-bold transition-colors", unread ? "bg-brand/20 text-content ring-1 ring-inset ring-brand/30" : "bg-[rgb(var(--mk-line)/0.08)] text-content-3")}>{unread}</span>
                  </h3>
                  <p className="mk-body mt-1.5">Reminders before meetings, new chat messages, invitations and tasks assigned to you. Click one to mark it read.</p>
                </div>
                <button
                  type="button"
                  onClick={() => setRead(Object.fromEntries(NOTIFICATIONS.map((_, i) => [i, true])))}
                  disabled={!unread}
                  className="inline-flex h-9 items-center gap-1.5 rounded-full px-3.5 text-[13px] text-content-2 ring-1 ring-inset ring-[rgb(var(--mk-line)/0.12)] transition-[color,background-color,opacity,transform] enabled:hover:bg-[rgb(var(--mk-line)/0.04)] enabled:hover:text-content enabled:active:scale-[0.97] disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/60"
                >
                  <Check className="h-3.5 w-3.5" /> Mark all read
                </button>
              </div>
              <ul className="mt-5 divide-y divide-[rgb(var(--mk-line)/0.07)] overflow-hidden rounded-2xl border border-[rgb(var(--mk-line)/0.08)] bg-[rgb(var(--mk-panel))]">
                {/* they arrive one at a time the first time you see them, as they would (after React Bits' AnimatedList) */}
                {NOTIFICATIONS.map((n, i) => (
                  <motion.li
                    key={n.title}
                    initial={reduce ? false : { opacity: 0, y: -10 }}
                    whileInView={{ opacity: 1, y: 0 }}
                    viewport={{ once: true, amount: 0.6 }}
                    transition={{ duration: 0.45, delay: 0.15 + i * 0.22, ease: [0.16, 1, 0.3, 1] }}
                  >
                    <button
                      type="button"
                      onClick={() => setRead((r) => ({ ...r, [i]: !r[i] }))}
                      aria-pressed={!!read[i]}
                      className="flex w-full items-center gap-3.5 px-4 py-2.5 text-left transition-colors hover:bg-[rgb(var(--mk-line)/0.03)] focus-visible:bg-[rgb(var(--mk-line)/0.04)] focus-visible:outline-none"
                    >
                      <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-[rgb(var(--mk-card))] text-content-2 ring-1 ring-inset ring-[rgb(var(--mk-line)/0.08)] [&_svg]:h-4 [&_svg]:w-4">
                        <n.icon />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className={cn("block truncate text-[14px] transition-colors", read[i] ? "text-content-3" : "font-medium text-content")}>{n.title}</span>
                        <span className="block truncate text-[12.5px] text-content-3">{n.meta}</span>
                      </span>
                      <span aria-hidden className={cn("h-2 w-2 shrink-0 rounded-full transition-[background-color,transform] duration-300", read[i] ? "scale-50 bg-transparent" : "bg-brand")} />
                    </button>
                  </motion.li>
                ))}
              </ul>
            </div>
          </Reveal>
          </div>

          {/* on tablets the three small cells share a row under the workspace */}
          <div className="grid min-w-0 gap-3 sm:gap-4 md:grid-cols-3 xl:col-span-4 xl:flex xl:flex-col">
          {/* working in */}
          <Reveal delay={0.05} className="flex flex-col xl:flex-auto">
            <Cell className="flex-1" title="Working in" body="Pick a workspace, and anything you schedule or record goes there.">
              <div className="rounded-2xl border border-[rgb(var(--mk-line)/0.08)] bg-[rgb(var(--mk-panel))] p-1.5" role="radiogroup" aria-label="Working in (demo)">
                <p className="px-2.5 pb-1.5 pt-1.5 text-[11px] font-semibold uppercase tracking-[0.06em] text-content-3">Working in</p>
                <span className="flex items-center gap-2.5 rounded-xl px-2.5 py-2 text-[13.5px] text-content-2">
                  <span className="flex-1">Personal</span>
                </span>
                {NAMES.map((n) => {
                  const on = ws === n;
                  return (
                    <button
                      key={n}
                      type="button"
                      role="radio"
                      aria-checked={on}
                      onClick={() => setWs(n)}
                      className={cn(
                        "flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left text-[13.5px] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/60",
                        on ? "bg-brand/[0.12] text-content" : "text-content-2 hover:bg-[rgb(var(--mk-line)/0.04)] hover:text-content"
                      )}
                    >
                      <span className="flex-1 truncate">{n}</span>
                      {on ? <Check className="h-4 w-4 text-brand" /> : <span className="text-[11px] font-semibold capitalize text-content-3">{WORKSPACES[n].role}</span>}
                    </button>
                  );
                })}
                <div className="mx-2.5 my-1.5 h-px bg-[rgb(var(--mk-line)/0.08)]" />
                <span className="flex items-center gap-2.5 rounded-xl px-2.5 py-2 text-[13.5px] text-content-2">
                  <span className="flex-1">All workspaces</span>
                  <ArrowUpRight className="h-4 w-4" />
                </span>
                <span className="flex items-center gap-2.5 rounded-xl px-2.5 py-2 text-[13.5px] text-content-2">
                  <Plus className="h-4 w-4" /> New workspace
                </span>
              </div>
            </Cell>
          </Reveal>

          {/* keyboard */}
          <Reveal delay={0.08} className="flex flex-col xl:flex-auto">
            <Cell className="flex-1" title="Keyboard shortcuts" body="Press ⌘1 to ⌘9 to jump between workspaces.">
              <div className="rounded-2xl border border-[rgb(var(--mk-line)/0.08)] bg-[rgb(var(--mk-panel))] p-1.5">
                {NAMES.map((n, i) => (
                  <button
                    key={n}
                    type="button"
                    onClick={() => setWs(n)}
                    className={cn(
                      "flex h-10 w-full items-center gap-2.5 rounded-xl px-2 text-left text-[13.5px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/60",
                      ws === n ? "text-content" : "text-content-2 hover:text-content"
                    )}
                  >
                    <WorkspaceGlyph name={n} size={24} />
                    <span className="flex-1 truncate">{n}</span>
                    <span className="flex gap-1">
                      <Kbd className={cn("transition-colors", ws === n && "border-brand/60 text-content")}>⌘</Kbd>
                      <Kbd className={cn("transition-colors", ws === n && "border-brand/60 text-content")}>{i + 1}</Kbd>
                    </span>
                  </button>
                ))}
              </div>
            </Cell>
          </Reveal>

          {/* your room */}
          <Reveal delay={0.1} className="flex flex-col xl:flex-auto">
            <Cell className="flex-1" title="Your room" body="A meeting link that never changes. Share it once and people can join you anytime.">
              <div className="flex flex-col gap-3">
                <span className="flex items-center gap-2 rounded-full bg-[rgb(var(--mk-panel))] py-1.5 pl-4 pr-1.5 ring-1 ring-inset ring-[rgb(var(--mk-line)/0.08)]">
                  <span className="min-w-0 flex-1 truncate font-mono text-[12.5px] text-content-2">syntra.app/meeting/mch-rqzv-tla</span>
                  <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-signal text-signal-on" aria-hidden>
                    <Copy className="h-3.5 w-3.5" />
                  </span>
                </span>
                <span className="inline-flex w-fit items-center gap-2 rounded-full bg-[rgb(var(--mk-panel))] px-3.5 py-2 text-[13px] font-semibold text-content ring-1 ring-inset ring-[rgb(var(--mk-line)/0.08)]">
                  Open your room <ArrowRight className="h-4 w-4" />
                </span>
              </div>
            </Cell>
          </Reveal>
          </div>
        </div>
      </div>
    </section>
  );
}
