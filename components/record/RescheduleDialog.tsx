"use client";

import { useEffect, useState } from "react";

import { listMeetingInvitees, rescheduleMeeting, setMeetingInvitees } from "@/actions/meeting.actions";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { useToast } from "@/hooks/use-toast";
import { fromInputs, toDateInput, toTimeInput } from "@/lib/format";

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const DURATIONS = [15, 30, 45, 60, 90, 120];
const durationLabel = (d: number) => (d < 60 ? `${d} minutes` : d === 60 ? "1 hour" : `${d / 60} hours`);

/**
 * Organiser-only: move a scheduled meeting and change who's invited.
 * Invitees are told once per change (calendar update, or email with .ics).
 */
export default function RescheduleDialog({
  open,
  onOpenChange,
  meeting,
  onSaved,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  meeting: { id: string; title: string; scheduledAt: Date | null; durationMinutes: number };
  onSaved: () => void;
}) {
  const { toast } = useToast();
  const [date, setDate] = useState("");
  const [time, setTime] = useState("");
  const [minutes, setMinutes] = useState("30");
  const [emails, setEmails] = useState("");
  const [initialEmails, setInitialEmails] = useState("");
  const [saving, setSaving] = useState(false);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    if (!open) return;
    const at = meeting.scheduledAt ? new Date(meeting.scheduledAt) : new Date(Date.now() + 3600_000);
    setDate(toDateInput(at));
    setTime(toTimeInput(at));
    setMinutes(String(meeting.durationMinutes));
    setLoaded(false);
    listMeetingInvitees(meeting.id)
      .then((rows) => {
        const list = rows.map((r) => r.email).join(", ");
        setEmails(list);
        setInitialEmails(list);
      })
      .catch(() => {})
      .finally(() => setLoaded(true));
  }, [open, meeting.id, meeting.scheduledAt, meeting.durationMinutes]);

  const when = fromInputs(date, time);
  const parsed = emails.split(/[\s,;]+/).map((e) => e.trim().toLowerCase()).filter(Boolean);
  const invalid = parsed.filter((e) => !EMAIL.test(e));

  const save = async () => {
    if (!when || invalid.length) return;
    setSaving(true);
    try {
      const moved = !meeting.scheduledAt || new Date(meeting.scheduledAt).getTime() !== when.getTime();
      const resized = Number(minutes) !== meeting.durationMinutes;
      const reinvited = emails !== initialEmails;
      if (!moved && !resized && !reinvited) {
        onOpenChange(false);
        return;
      }
      if (moved || resized) await rescheduleMeeting({ meetingId: meeting.id, startsAt: when.toISOString(), durationMinutes: Number(minutes) });
      if (reinvited) await setMeetingInvitees({ meetingId: meeting.id, emails: parsed });
      toast({ title: "Meeting updated", description: parsed.length ? "Everyone invited gets the updated invitation." : undefined });
      onSaved();
      onOpenChange(false);
    } catch (e) {
      toast({ title: "Couldn't update this meeting", description: e instanceof Error ? e.message : undefined, variant: "destructive" });
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Reschedule or invite</DialogTitle>
          <DialogDescription>
            Changes to <span className="font-semibold text-content">{meeting.title}</span> are sent to everyone invited.
          </DialogDescription>
        </DialogHeader>
        <div className="flex flex-col gap-4">
          <div className="grid grid-cols-2 gap-2">
            <label className="flex flex-col gap-1.5 text-[12px] font-semibold text-content-2">
              Day
              <Input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
            </label>
            <label className="flex flex-col gap-1.5 text-[12px] font-semibold text-content-2">
              Time
              <Input type="time" step={300} value={time} onChange={(e) => setTime(e.target.value)} />
            </label>
          </div>
          <div className="flex flex-col gap-1.5 text-[12px] font-semibold text-content-2">
            Length
            <Select value={minutes} onValueChange={setMinutes}>
              <SelectTrigger aria-label="Length">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {[...new Set([...DURATIONS, meeting.durationMinutes])]
                  .sort((a, b) => a - b)
                  .map((d) => (
                    <SelectItem key={d} value={String(d)}>
                      {durationLabel(d)}
                    </SelectItem>
                  ))}
              </SelectContent>
            </Select>
          </div>
          <label className="flex flex-col gap-1.5 text-[12px] font-semibold text-content-2">
            Invitees
            <Textarea value={emails} onChange={(e) => setEmails(e.target.value)} disabled={!loaded} placeholder={loaded ? "name@company.com, another@company.com" : "Loading who's invited…"} />
          </label>
          {invalid.length > 0 && <p className="text-[12.5px] text-danger">Check {invalid.slice(0, 3).join(", ")}: not an email address.</p>}
          {when && when.getTime() < Date.now() && <p className="text-[12.5px] text-danger">That time has already passed.</p>}
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            Close
          </Button>
          <Button disabled={saving || !loaded || !when || when.getTime() < Date.now() || invalid.length > 0} onClick={save}>
            {saving ? "Saving…" : "Save changes"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
