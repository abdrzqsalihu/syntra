"use client";

import * as DialogPrimitive from "@radix-ui/react-dialog";
import { ArrowUpRight, Clapperboard, Clock3, LayoutGrid, Link2, List, Play, Search, X } from "lucide-react";
import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";

import type { MyRecording } from "@/actions/library.actions";
import PageSkeleton from "@/components/paper/PageSkeleton";
import { Developing, TakePlayer } from "@/components/record/RecordingWindow";
import { WorkspaceGlyph } from "@/components/ui/bits";
import { useShell } from "@/components/shell/ShellProvider";
import { Empty, PageHeader, Panel, Pill } from "@/components/ui/bits";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectSeparator, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useToast } from "@/hooks/use-toast";
import { clock, durationWords, longDate, relative, shortDate, timecode } from "@/lib/format";
import { dur, ease, gsap, prefersReducedMotion, useEntrance } from "@/lib/motion";
import { useNow } from "@/lib/useNow";
import { cn } from "@/lib/utils";

const EVERYWHERE = "__all";
const PERSONAL = "__personal";
type Status = "all" | "ready" | "processing";

function Thumb({ r, className, playing }: { r: MyRecording; className?: string; playing?: boolean }) {
  const video = useRef<HTMLVideoElement>(null);
  const [broken, setBroken] = useState(false);
  const ready = r.status === "ready" && r.url && !broken;
  useEffect(() => {
    const v = video.current;
    if (!v || !ready) return;
    if (playing) v.play().catch(() => {});
    else {
      v.pause();
      v.currentTime = 1;
    }
  }, [playing, ready]);
  return (
    <span className={cn("surface-studio relative block overflow-hidden bg-sunken", className)}>
      {ready ? (
        <video ref={video} src={`${r.url}#t=1`} muted playsInline loop preload="metadata" onError={() => setBroken(true)} className="h-full w-full object-cover" />
      ) : (
        <span className="grid h-full w-full place-items-center">
          <Clapperboard className={cn("h-6 w-6", r.status === "failed" ? "text-danger/70" : "text-content-3")} strokeWidth={1.5} />
        </span>
      )}
      {r.durationS ? <span className="absolute bottom-2 left-2 rounded-md bg-black/75 px-1.5 py-0.5 font-mono text-[10.5px] font-medium text-white">{timecode(r.durationS)}</span> : null}
      {r.status === "processing" && <span className="absolute bottom-2 left-2 rounded-md bg-warn px-1.5 py-0.5 text-[10.5px] font-bold text-black">Processing</span>}
    </span>
  );
}

function Card({ r, onOpen }: { r: MyRecording; onOpen: () => void }) {
  const [hover, setHover] = useState(false);
  const { toast } = useToast();
  const at = r.meetingStartedAt ?? r.createdAt;
  return (
    <Panel data-reveal as="article" className="group overflow-hidden p-2 transition-[border-color,transform] duration-300 hover:-translate-y-0.5 hover:border-hairline-strong">
      <button
        onClick={onOpen}
        disabled={r.status === "failed"}
        onPointerEnter={() => setHover(true)}
        onPointerLeave={() => setHover(false)}
        className="relative block w-full overflow-hidden rounded-[16px] text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-signal/60"
        aria-label={`Play ${r.meetingTitle}`}
      >
        <Thumb r={r} playing={hover} className="aspect-video w-full" />
        <span className="absolute inset-0 grid place-items-center bg-black/0 transition-colors group-hover:bg-black/20">
          <span className="grid h-12 w-12 scale-90 place-items-center rounded-full bg-white/95 text-black opacity-0 transition-all duration-300 group-hover:scale-100 group-hover:opacity-100">
            <Play className="ml-0.5 h-5 w-5" fill="currentColor" />
          </span>
        </span>
      </button>
      <div className="px-2.5 pb-2 pt-3">
        <p className="truncate text-[14px] font-bold text-content">{r.meetingTitle}</p>
        <p className="mt-1 flex items-center gap-1.5 truncate text-[12px] text-content-3">
          <WorkspaceGlyph name={r.workspaceName ?? "Personal"} size={16} />
          {r.workspaceName ?? "Personal"} · {relative(at)}
        </p>
        <div className="mt-3 flex items-center gap-1.5">
          <Pill tone={r.workspaceName ? "signal" : "neutral"}>{r.workspaceName ? "Workspace" : "Personal"}</Pill>
          {r.status !== "ready" && <Pill tone={r.status === "failed" ? "live" : "warn"}>{r.status === "failed" ? "Failed" : "Processing"}</Pill>}
          <span className="ml-auto flex items-center gap-1">
            {r.url && (
              <button
                onClick={async () => {
                  // The meeting's record page, not a media URL: whoever opens it
                  // still has to be allowed to see the meeting.
                  await navigator.clipboard.writeText(`${window.location.origin}/meetings/${r.meetingId}`);
                  toast({ title: "Link copied", description: "Only people with access to this meeting can watch it." });
                }}
                className="grid h-8 w-8 place-items-center rounded-full text-content-3 hover:bg-content/[0.06] hover:text-content"
                aria-label="Copy link to this recording's meeting"
              >
                <Link2 className="h-4 w-4" />
              </button>
            )}
            <Link href={`/meetings/${r.meetingId}`} className="grid h-8 w-8 place-items-center rounded-full text-content-3 hover:bg-content/[0.06] hover:text-content" aria-label="Open the meeting">
              <ArrowUpRight className="h-4 w-4" />
            </Link>
          </span>
        </div>
      </div>
    </Panel>
  );
}

/**
 * The recordings library: the latest take featured large, then everything
 * else as a grid (or list) of video cards that preview silently on hover.
 * Filters are chips; playback opens in a dark full-screen viewer.
 */
export default function ContactSheet({ recordings, failed }: { recordings: MyRecording[]; failed: boolean }) {
  const { workspaces } = useShell();
  const now = useNow(60_000);
  const [where, setWhere] = useState(EVERYWHERE);
  const [status, setStatus] = useState<Status>("all");
  const [find, setFind] = useState("");
  const [layout, setLayout] = useState<"grid" | "list">("grid");
  const [open, setOpen] = useState<MyRecording | null>(null);
  const grid = useRef<HTMLDivElement>(null);
  const scope = useEntrance<HTMLDivElement>([!!now]);

  const rows = useMemo(() => {
    const q = find.trim().toLowerCase();
    return recordings.filter((r) => {
      if (where === PERSONAL && r.workspaceId) return false;
      if (where !== EVERYWHERE && where !== PERSONAL && r.workspaceId !== where) return false;
      if (status !== "all" && r.status !== status) return false;
      if (q && !r.meetingTitle.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [recordings, where, status, find]);

  const featured = rows.find((r) => r.status === "ready" && r.url) ?? null;
  const rest = featured ? rows.filter((r) => r.id !== featured.id) : rows;
  const totalS = recordings.reduce((s, r) => s + (r.durationS ?? 0), 0);

  const swap = (fn: () => void) => {
    fn();
    if (grid.current && !prefersReducedMotion())
      requestAnimationFrame(() => gsap.fromTo(grid.current!.children, { autoAlpha: 0, y: 10 }, { autoAlpha: 1, y: 0, duration: dur.md, stagger: 0.03, ease: ease.enter, clearProps: "transform" }));
  };

  if (!now) return <PageSkeleton rows={4} />;

  return (
    <div ref={scope} className="mx-auto flex w-full max-w-[1480px] flex-col gap-5">
      <PageHeader
        title="Recordings"
        subtitle={`${recordings.length} recordings${totalS ? ` · ${durationWords(totalS)} in total` : ""}`}
        actions={
          <div className="flex items-center gap-1 rounded-full bg-sheet p-1 ring-1 ring-inset ring-hairline">
            {(["grid", "list"] as const).map((l) => (
              <button
                key={l}
                onClick={() => swap(() => setLayout(l))}
                aria-pressed={layout === l}
                className={cn("grid h-8 w-9 place-items-center rounded-full transition-colors", layout === l ? "bg-content text-canvas" : "text-content-3 hover:text-content")}
                aria-label={l === "grid" ? "Grid view" : "List view"}
              >
                {l === "grid" ? <LayoutGrid className="h-4 w-4" /> : <List className="h-4 w-4" />}
              </button>
            ))}
          </div>
        }
      />

      {/* tabs + filters */}
      <div data-enter className="flex flex-col gap-3">
        <div className="flex gap-6 border-b border-hairline">
          {(["all", "ready", "processing"] as Status[]).map((s) => (
            <button
              key={s}
              onClick={() => swap(() => setStatus(s))}
              className={cn("-mb-px h-10 border-b-2 text-[13.5px] font-bold capitalize transition-colors", status === s ? "border-brand text-content" : "border-transparent text-content-3 hover:text-content-2")}
            >
              {s === "all" ? "All" : s}
              <span className="ml-1.5 text-[11.5px] text-content-3">{s === "all" ? recordings.length : recordings.filter((r) => r.status === s).length}</span>
            </button>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Select value={where} onValueChange={(v) => swap(() => setWhere(v))}>
            <SelectTrigger variant="inline" aria-label="Workspace">
              <SelectValue>
                {where === EVERYWHERE ? "All workspaces" : where === PERSONAL ? "Personal" : workspaces.find((w) => w.id === where)?.name ?? "Workspace"}
              </SelectValue>
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={EVERYWHERE}>All workspaces</SelectItem>
              <SelectItem value={PERSONAL}>Personal</SelectItem>
              {workspaces.length > 0 && <SelectSeparator />}
              {workspaces.map((w) => (
                <SelectItem key={w.id} value={w.id}>
                  {w.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          {(where !== EVERYWHERE || status !== "all" || find) && (
            <button
              onClick={() => swap(() => (setWhere(EVERYWHERE), setStatus("all"), setFind("")))}
              className="flex h-9 items-center gap-1.5 rounded-full px-3 text-[13px] font-semibold text-content-3 hover:text-content"
            >
              <X className="h-3.5 w-3.5" /> Clear filters
            </button>
          )}
          <label className="ml-auto flex h-10 w-full items-center gap-2 rounded-full bg-sheet px-4 ring-1 ring-inset ring-hairline focus-within:ring-signal/60 sm:w-[280px]">
            <Search className="h-4 w-4 text-content-3" strokeWidth={1.8} />
            <input value={find} onChange={(e) => setFind(e.target.value)} placeholder="Search by meeting title" aria-label="Search recordings" className="min-w-0 flex-1 bg-transparent text-[13px] text-content outline-none placeholder:text-content-3" />
          </label>
        </div>
      </div>

      {failed ? (
        <Panel>
          <Empty icon={<Clapperboard />} title="Recordings couldn't be loaded" body="Something went wrong on our side. Refresh in a moment." className="py-14" />
        </Panel>
      ) : rows.length === 0 ? (
        <Panel>
          <Empty
            icon={<Clapperboard />}
            title={recordings.length ? "Nothing matches these filters" : "No recordings yet"}
            body={recordings.length ? undefined : "Press Record in any meeting. When it ends, the recording is processed and appears here and on the meeting page."}
            className="py-16"
          />
        </Panel>
      ) : (
        <>
          {featured && status !== "processing" && (
            <section data-enter>
              <h2 className="mb-3 text-[15px] font-bold text-content">Latest recording</h2>
              <Panel className="grid gap-5 p-3 md:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)] md:p-4">
                <button onClick={() => setOpen(featured)} className="group relative overflow-hidden rounded-[18px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-signal/60" aria-label={`Play ${featured.meetingTitle}`}>
                  <Thumb r={featured} className="aspect-video w-full" />
                  <span className="absolute inset-0 grid place-items-center bg-black/15 transition-colors group-hover:bg-black/30">
                    <span className="grid h-16 w-16 place-items-center rounded-full bg-white text-black transition-transform duration-300 group-hover:scale-105">
                      <Play className="ml-1 h-6 w-6" fill="currentColor" />
                    </span>
                  </span>
                </button>
                <div className="flex min-w-0 flex-col py-2 md:pr-3">
                  <h3 className="text-[22px] font-bold leading-tight tracking-head text-content">{featured.meetingTitle}</h3>
                  <p className="mt-2 flex items-center gap-2 text-[13px] text-content-2">
                    <WorkspaceGlyph name={featured.workspaceName ?? "Personal"} size={20} />
                    {featured.workspaceName ?? "Personal"} · {relative(featured.meetingStartedAt ?? featured.createdAt, now)}
                  </p>
                  <div className="mt-4 flex flex-wrap gap-1.5">
                    <Pill tone="signal">{featured.workspaceName ? "Workspace" : "Personal"}</Pill>
                    {featured.durationS ? (
                      <Pill>
                        <Clock3 className="h-3.5 w-3.5" /> {durationWords(featured.durationS)}
                      </Pill>
                    ) : null}
                  </div>
                  <dl className="mt-6 grid grid-cols-2 gap-4 text-[12.5px]">
                    <div>
                      <dt className="text-content-3">Recorded</dt>
                      <dd className="mt-0.5 font-bold text-content">{longDate(featured.meetingStartedAt ?? featured.createdAt)}</dd>
                    </div>
                    <div>
                      <dt className="text-content-3">Started at</dt>
                      <dd className="mt-0.5 font-mono font-medium text-content">{clock(featured.meetingStartedAt ?? featured.createdAt)}</dd>
                    </div>
                  </dl>
                  <div className="mt-auto flex flex-wrap gap-2 pt-6">
                    <Button onClick={() => setOpen(featured)}>
                      <Play fill="currentColor" /> Play
                    </Button>
                    <Button asChild variant="soft">
                      <Link href={`/meetings/${featured.meetingId}`}>Meeting notes</Link>
                    </Button>
                  </div>
                </div>
              </Panel>
            </section>
          )}

          {rest.length > 0 && (
            <section>
              <h2 data-enter className="mb-3 text-[15px] font-bold text-content">{featured && status !== "processing" ? "All recordings" : "Recordings"}</h2>
              {layout === "grid" ? (
                <div ref={grid} className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4">
                  {rest.map((r) => (
                    <Card key={r.id} r={r} onOpen={() => setOpen(r)} />
                  ))}
                </div>
              ) : (
                <Panel>
                  <div ref={grid} className="p-2">
                    {rest.map((r) => (
                      <button
                        key={r.id}
                        onClick={() => r.status !== "failed" && setOpen(r)}
                        className="group grid w-full grid-cols-[128px_minmax(0,1fr)_auto] items-center gap-4 rounded-2xl p-2 text-left transition-colors hover:bg-content/[0.04]"
                      >
                        <Thumb r={r} className="aspect-video w-full rounded-xl" />
                        <span className="min-w-0">
                          <span className="block truncate text-[14px] font-bold text-content">{r.meetingTitle}</span>
                          <span className="mt-1 block truncate text-[12px] text-content-3">
                            {r.workspaceName ?? "Personal"} · {shortDate(r.meetingStartedAt ?? r.createdAt)} at {clock(r.meetingStartedAt ?? r.createdAt)}
                          </span>
                        </span>
                        <span className="pr-2 font-mono text-[12px] text-content-2">{r.durationS ? timecode(r.durationS) : r.status}</span>
                      </button>
                    ))}
                  </div>
                </Panel>
              )}
            </section>
          )}
        </>
      )}

      <DialogPrimitive.Root open={!!open} onOpenChange={(o) => !o && setOpen(null)}>
        <DialogPrimitive.Portal>
          <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-black/90 backdrop-blur-sm data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0" />
          <DialogPrimitive.Content
            aria-describedby={undefined}
            className="surface-studio fixed inset-0 z-50 flex flex-col bg-transparent text-content outline-none data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 data-[state=open]:zoom-in-[0.98]"
          >
            {open && (
              <>
                <div className="flex items-center gap-4 px-5 pb-3 pt-[max(1rem,env(safe-area-inset-top))] sm:px-8">
                  <div className="min-w-0 flex-1">
                    <DialogPrimitive.Title className="truncate text-[18px] font-bold">{open.meetingTitle}</DialogPrimitive.Title>
                    <p className="text-[12.5px] text-content-3">
                      {open.workspaceName ?? "Personal"} · {longDate(open.meetingStartedAt ?? open.createdAt)}
                    </p>
                  </div>
                  <Button asChild variant="soft" size="sm" className="hidden sm:inline-flex">
                    <Link href={`/meetings/${open.meetingId}`} onClick={() => setOpen(null)}>
                      Meeting notes <ArrowUpRight />
                    </Link>
                  </Button>
                  <DialogPrimitive.Close className="grid h-10 w-10 place-items-center rounded-full ring-1 ring-inset ring-hairline-strong text-content-2 hover:text-content" aria-label="Close">
                    <X className="h-4 w-4" />
                  </DialogPrimitive.Close>
                </div>
                <div className="grid flex-1 place-items-center px-3 pb-6 sm:px-8">
                  <div className="w-full max-w-[1200px]">{open.status === "ready" && open.url ? <TakePlayer key={open.id} src={open.url} parts={open.parts} label={open.meetingTitle} /> : <Developing failed={open.status === "failed"} />}</div>
                </div>
              </>
            )}
          </DialogPrimitive.Content>
        </DialogPrimitive.Portal>
      </DialogPrimitive.Root>
    </div>
  );
}
