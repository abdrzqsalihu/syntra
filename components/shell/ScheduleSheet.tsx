"use client";

import { ArrowRight, CalendarCheck2, CalendarDays, Check, Clock3, Copy, X } from "lucide-react";
import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";

import { getMyBusyTimes } from "@/actions/calendar.actions";
import { createMeeting } from "@/actions/meeting.actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectSeparator, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet";
import { useMediaQuery } from "@/hooks/useMediaQuery";
import { useToast } from "@/hooks/use-toast";
import { clock, fromInputs, isSameDay, longDate, meetingUrl, relative, startOfDay, toDateInput, toTimeInput } from "@/lib/format";
import { dur, ease, gsap, prefersReducedMotion, pulse } from "@/lib/motion";
import { cn } from "@/lib/utils";

import { useShell } from "./ShellProvider";
import { WorkspaceGlyph } from "@/components/ui/bits";

const PERSONAL = "__personal";
const DURATIONS = [15, 30, 45, 60, 90, 120];
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const SLOTS = ["09:00", "09:30", "10:00", "10:30", "11:00", "11:30", "13:00", "13:30", "14:00", "14:30", "15:00", "15:30", "16:00", "16:30", "17:00", "17:30"];

function Label({ children }: { children: React.ReactNode }) {
  return <p className="mb-2.5 text-[12px] font-semibold text-content-2">{children}</p>;
}

/**
 * Scheduling as picking, not typing: name it, tap a day on the two-week
 * strip, tap a time slot (or type one), choose where it belongs. A summary
 * card confirms the choice live; the sheet then becomes the confirmation
 * with the invite link ready to copy.
 */
export default function ScheduleSheet({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const { workspaces, workspaceId } = useShell();
  const { toast } = useToast();
  const wide = useMediaQuery("(min-width: 768px)");
  const [title, setTitle] = useState("");
  const [date, setDate] = useState("");
  const [time, setTime] = useState("");
  const [where, setWhere] = useState<string>(PERSONAL);
  const [minutes, setMinutes] = useState("30");
  const [guests, setGuests] = useState<string[]>([]);
  const [guestDraft, setGuestDraft] = useState("");
  const [busyRanges, setBusyRanges] = useState<{ start: number; end: number }[]>([]);
  const [busy, setBusy] = useState(false);
  const [created, setCreated] = useState<{ id: string; code: string; when: Date; title: string } | null>(null);
  const done = useRef<HTMLDivElement>(null);
  const copyBtn = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    const d = new Date(Date.now() + 40 * 60_000);
    d.setMinutes(d.getMinutes() < 30 ? 30 : 60, 0, 0);
    setTitle("");
    setDate(toDateInput(d));
    setTime(toTimeInput(d));
    setWhere(workspaceId ?? PERSONAL);
    setMinutes("30");
    setGuests([]);
    setGuestDraft("");
    setCreated(null);
    setBusy(false);
  }, [open, workspaceId]);

  useEffect(() => {
    if (created && done.current && !prefersReducedMotion()) gsap.fromTo(done.current.querySelectorAll("[data-step]"), { y: 12, autoAlpha: 0 }, { y: 0, autoAlpha: 1, duration: dur.md, stagger: 0.06, ease: ease.enter });
  }, [created]);

  // Free/busy from a connected calendar (times only, never event details): busy slots are marked, still pickable.
  useEffect(() => {
    if (!open || !date) return;
    const dayStart = fromInputs(date, "00:00");
    if (!dayStart) return;
    let live = true;
    getMyBusyTimes(dayStart.toISOString(), new Date(dayStart.getTime() + 86_400_000).toISOString())
      .then((rs) => live && setBusyRanges(rs.map((r) => ({ start: +new Date(r.start), end: +new Date(r.end) }))))
      .catch(() => live && setBusyRanges([]));
    return () => {
      live = false;
    };
  }, [open, date]);

  const days = useMemo(() => Array.from({ length: 14 }, (_, i) => new Date(startOfDay(new Date()).getTime() + i * 86_400_000)), [open]); // eslint-disable-line react-hooks/exhaustive-deps
  const when = useMemo(() => fromInputs(date, time), [date, time]);
  const inPast = when ? when.getTime() < Date.now() - 60_000 : false;
  const wsName = where === PERSONAL ? "Personal" : workspaces.find((w) => w.id === where)?.name ?? "Workspace";

  /** Commits typed addresses (comma, space or Enter separated); returns the full list. */
  const commitGuests = (raw = guestDraft) => {
    const parts = raw.split(/[\s,;]+/).map((p) => p.trim().toLowerCase()).filter(Boolean);
    const valid = parts.filter((p) => EMAIL.test(p));
    const next = [...new Set([...guests, ...valid])].slice(0, 50);
    setGuests(next);
    setGuestDraft(parts.filter((p) => !EMAIL.test(p)).join(" "));
    return next;
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!when || inPast || busy) return;
    setBusy(true);
    try {
      const finalTitle = title.trim() || "Untitled meeting";
      const invitees = commitGuests();
      const { id, code } = await createMeeting({
        description: finalTitle,
        startsAt: when.toISOString(),
        workspaceId: where === PERSONAL ? undefined : where,
        durationMinutes: Number(minutes),
        invitees,
      });
      setCreated({ id, code, when, title: finalTitle });
    } catch (err) {
      console.error(err);
      toast({ title: "Couldn't schedule that meeting", description: "Try again in a moment.", variant: "destructive" });
    } finally {
      setBusy(false);
    }
  };

  const copy = async () => {
    if (!created) return;
    await navigator.clipboard.writeText(meetingUrl(created.code));
    pulse(copyBtn.current);
    toast({ title: "Invite link copied" });
  };

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side={wide ? "right" : "bottom"} className="overflow-y-auto sm:max-w-[480px] md:m-3 md:h-[calc(100%-24px)] md:rounded-panel md:border">
        {!created ? (
          <form onSubmit={submit} className="flex min-h-full flex-col">
            <div className="px-6 pb-2 pt-6">
              <span className="grid h-11 w-11 place-items-center rounded-2xl bg-brand text-white">
                <CalendarDays className="h-5 w-5" strokeWidth={1.9} />
              </span>
              <SheetTitle className="mt-4">Schedule a meeting</SheetTitle>
              <SheetDescription className="mt-1">Pick a day and time; everyone gets the same link.</SheetDescription>
            </div>

            <div className="flex flex-col gap-6 px-6 py-5">
              <div>
                <Label>Title</Label>
                <Input autoFocus value={title} maxLength={120} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. Weekly product sync" aria-label="Title" />
              </div>

              <div>
                <Label>Day</Label>
                <div className="-mx-6 flex gap-2 overflow-x-auto px-6 pb-1">
                  {days.map((d) => {
                    const sel = date === toDateInput(d);
                    return (
                      <button
                        key={d.toISOString()}
                        type="button"
                        onClick={() => setDate(toDateInput(d))}
                        className={cn(
                          "flex w-[58px] shrink-0 flex-col items-center gap-0.5 rounded-2xl py-2.5 transition-colors",
                          sel ? "bg-brand/[0.18] text-content ring-1 ring-inset ring-brand/40" : "bg-sunken text-content ring-1 ring-inset ring-hairline hover:ring-hairline-strong"
                        )}
                      >
                        <span className={cn("text-[11px] font-semibold", sel ? "text-content-2" : "text-content-3")}>
                          {isSameDay(d, new Date()) ? "Today" : d.toLocaleDateString(undefined, { weekday: "short" })}
                        </span>
                        <span className="text-[17px] font-bold">{d.getDate()}</span>
                        <span className={cn("text-[10.5px]", sel ? "text-content-2" : "text-content-3")}>{d.toLocaleDateString(undefined, { month: "short" })}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between">
                  <Label>Time</Label>
                  <label className="-mt-2.5 flex h-8 items-center gap-1.5 rounded-full bg-sunken px-3 ring-1 ring-inset ring-hairline">
                    <Clock3 className="h-3.5 w-3.5 text-content-3" />
                    <input type="time" step={300} value={time} onChange={(e) => setTime(e.target.value)} aria-label="Custom time" className="bg-transparent font-mono text-[12px] text-content outline-none" />
                  </label>
                </div>
                <div className="grid grid-cols-4 gap-2">
                  {SLOTS.map((t) => {
                    const slot = fromInputs(date, t);
                    const past = slot ? slot.getTime() < Date.now() : false;
                    const sel = time === t;
                    const busySlot = slot ? busyRanges.some((b) => slot.getTime() < b.end && slot.getTime() + Number(minutes) * 60_000 > b.start) : false;
                    return (
                      <button
                        key={t}
                        type="button"
                        disabled={past}
                        onClick={() => setTime(t)}
                        title={busySlot ? "You have something in your calendar then" : undefined}
                        className={cn(
                          "h-10 rounded-xl font-mono text-[12.5px] font-medium transition-colors disabled:opacity-30",
                          busySlot && !sel && "line-through decoration-content-3/60",
                          sel ? "bg-content text-canvas" : "bg-sunken text-content-2 ring-1 ring-inset ring-hairline hover:text-content hover:ring-hairline-strong"
                        )}
                      >
                        {t}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <Label>Length</Label>
                <Select value={minutes} onValueChange={setMinutes}>
                  <SelectTrigger aria-label="Length">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {DURATIONS.map((d) => (
                      <SelectItem key={d} value={String(d)}>
                        {d < 60 ? `${d} minutes` : d === 60 ? "1 hour" : `${d / 60} hours`}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div>
                <Label>Invite people (optional)</Label>
                {guests.length > 0 && (
                  <ul className="mb-2 flex flex-wrap gap-1.5">
                    {guests.map((g) => (
                      <li key={g} className="flex h-7 items-center gap-1 rounded-full bg-sunken pl-3 pr-1 text-[12px] text-content ring-1 ring-inset ring-hairline">
                        {g}
                        <button type="button" aria-label={`Remove ${g}`} onClick={() => setGuests(guests.filter((x) => x !== g))} className="grid h-5 w-5 place-items-center rounded-full text-content-3 hover:text-content">
                          <X className="h-3 w-3" />
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
                <Input
                  value={guestDraft}
                  onChange={(e) => (/[,;\s]$/.test(e.target.value) ? commitGuests(e.target.value) : setGuestDraft(e.target.value))}
                  onKeyDown={(e) => {
                    // Enter adds the address; it never schedules the meeting from here.
                    if (e.key === "Enter") {
                      e.preventDefault();
                      if (guestDraft.trim()) commitGuests();
                    }
                  }}
                  onBlur={() => guestDraft.trim() && commitGuests()}
                  placeholder="name@company.com"
                  type="text"
                  inputMode="email"
                  autoComplete="off"
                  aria-label="Invite by email"
                />
                <p className="mt-1.5 text-[12px] text-content-3">They get an email with a calendar invitation. People with a Syntra account in this workspace skip the waiting room.</p>
              </div>

              <div>
                <Label>Workspace</Label>
                <Select value={where} onValueChange={setWhere}>
                  <SelectTrigger aria-label="Workspace">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value={PERSONAL}>Personal (only you)</SelectItem>
                    {workspaces.length > 0 && <SelectSeparator />}
                    {workspaces.map((w) => (
                      <SelectItem key={w.id} value={w.id}>
                        {w.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className={cn("flex items-center gap-3 rounded-2xl p-4 ring-1 ring-inset", inPast ? "bg-danger/10 ring-danger/30" : "bg-sunken ring-hairline")}>
                <WorkspaceGlyph name={wsName} size={36} />
                <div className="min-w-0 flex-1" aria-live="polite">
                  <p className="truncate text-[13.5px] font-bold text-content">{title.trim() || "Untitled meeting"}</p>
                  <p className={cn("text-[12.5px]", inPast ? "text-danger" : "text-content-2")}>
                    {!when ? "Pick a day and time" : inPast ? "That time has already passed" : `${longDate(when)} · ${clock(when)} · ${relative(when)}`}
                  </p>
                </div>
              </div>
            </div>

            <div className="mt-auto flex items-center justify-end gap-2 border-t border-hairline px-6 py-4">
              <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={!when || inPast || busy}>
                <Check /> {busy ? "Scheduling…" : "Schedule"}
              </Button>
            </div>
          </form>
        ) : (
          <div ref={done} className="flex min-h-full flex-col">
            <div className="flex flex-col items-center px-6 pb-6 pt-14 text-center">
              <span data-step className="grid h-16 w-16 place-items-center rounded-full bg-ok/15 text-ok">
                <CalendarCheck2 className="h-7 w-7" strokeWidth={1.8} />
              </span>
              <SheetTitle data-step className="mt-5">
                Meeting scheduled
              </SheetTitle>
              <SheetDescription data-step className="mt-1.5">
                <span className="font-semibold text-content">{created.title}</span> · {longDate(created.when)} at {clock(created.when)}
              </SheetDescription>
            </div>
            <div data-step className="mx-6 flex items-center gap-2 rounded-full bg-sunken py-1.5 pl-4 pr-1.5 ring-1 ring-inset ring-hairline">
              <span className="min-w-0 flex-1 truncate font-mono text-[12px] text-content-2">{meetingUrl(created.code).replace(/^https?:\/\//, "")}</span>
              <button ref={copyBtn} onClick={copy} className="flex h-9 shrink-0 items-center gap-1.5 rounded-full bg-tile px-4 text-[12.5px] font-bold text-content ring-1 ring-inset ring-hairline">
                <Copy className="h-3.5 w-3.5" /> Copy
              </button>
            </div>
            <p data-step className="mx-6 mt-3 text-center text-[12.5px] text-content-3">
              Anyone with the link can ask to join. You let them in from the meeting.
            </p>
            <div className="mt-auto flex items-center justify-end gap-2 border-t border-hairline px-6 py-4">
              <Button asChild variant="soft">
                <Link href={`/meetings/${created.id}`} onClick={() => onOpenChange(false)}>
                  View details <ArrowRight />
                </Link>
              </Button>
              <Button type="button" onClick={() => onOpenChange(false)}>
                Done
              </Button>
            </div>
          </div>
        )}
      </SheetContent>
    </Sheet>
  );
}
