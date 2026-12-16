"use client";

import { Check, ChevronDown, Lock, Search, UserCheck, Users } from "lucide-react";
import { useEffect, useMemo, useState } from "react";

import type { NotesState } from "@/actions/notes.actions";
import { Avatar } from "@/components/ui/bits";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { cn } from "@/lib/utils";

type Visibility = NotesState["visibility"];

const OPTIONS: { value: Visibility; label: string; hint: string; icon: typeof Users }[] = [
  { value: "everyone", label: "Everyone in this meeting", hint: "Anyone with access to the meeting can read the notes", icon: Users },
  { value: "selected", label: "Only selected people", hint: "The host plus the people you choose", icon: UserCheck },
  { value: "host", label: "Private to the host", hint: "Only the host can read them", icon: Lock },
];

export function visibilityLabel(state: Pick<NotesState, "visibility" | "access">) {
  if (state.visibility === "selected") return `Only selected people · ${state.access.length + 1}`;
  if (state.visibility === "host") return "Private to the host";
  return "Everyone in this meeting";
}

/**
 * Notes visibility: a status chip everyone sees, which opens the access
 * editor for the host and meeting admins. Changes are saved server-side
 * (setNotesVisibility) and take effect on the next read anywhere.
 */
export default function NotesAccess({
  state,
  onSave,
  compact = false,
}: {
  state: NotesState;
  onSave: (visibility: Visibility, access: string[]) => Promise<boolean>;
  compact?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [visibility, setVisibility] = useState<Visibility>(state.visibility);
  const [picked, setPicked] = useState<Set<string>>(new Set(state.access.map((a) => a.id)));
  const [find, setFind] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    setVisibility(state.visibility);
    setPicked(new Set(state.access.map((a) => a.id)));
    setFind("");
  }, [open, state.visibility, state.access]);

  const people = useMemo(() => {
    const q = find.trim().toLowerCase();
    return state.candidates.filter((c) => !q || c.name.toLowerCase().includes(q));
  }, [state.candidates, find]);

  const Icon = OPTIONS.find((o) => o.value === state.visibility)!.icon;
  const chip = (
    <span
      className={cn(
        "inline-flex h-8 max-w-full items-center gap-1.5 rounded-full px-3 text-[12px] font-semibold ring-1 ring-inset",
        state.visibility === "everyone" ? "text-content-2 ring-hairline" : "bg-gold/15 text-gold ring-gold/30"
      )}
    >
      <Icon className="h-3.5 w-3.5 shrink-0" strokeWidth={2} />
      <span className="truncate">{compact && state.visibility === "everyone" ? "Everyone" : visibilityLabel(state)}</span>
      {state.canManage && <ChevronDown className="h-3.5 w-3.5 shrink-0 opacity-60" />}
    </span>
  );

  if (!state.canManage) return <span title={`Notes are visible to: ${visibilityLabel(state).toLowerCase()}`}>{chip}</span>;

  const changed =
    visibility !== state.visibility || (visibility === "selected" && (picked.size !== state.access.length || state.access.some((a) => !picked.has(a.id))));

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button className="max-w-full rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-signal/50" aria-label="Who can read the notes">
          {chip}
        </button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-[340px]">
        <div className="px-4 pb-2 pt-4">
          <p className="text-[14px] font-bold text-content">Who can read the notes</p>
          <p className="mt-0.5 text-[12px] text-content-3">Applies to notes and decisions, during and after the meeting.</p>
        </div>
        <div role="radiogroup" className="flex flex-col gap-1 px-2">
          {OPTIONS.map((o) => (
            <button
              key={o.value}
              role="radio"
              aria-checked={visibility === o.value}
              onClick={() => setVisibility(o.value)}
              className={cn("flex items-start gap-3 rounded-2xl p-2.5 text-left transition-colors", visibility === o.value ? "bg-signal/10 ring-1 ring-inset ring-signal/40" : "hover:bg-content/[0.04]")}
            >
              <span className={cn("mt-0.5 grid h-5 w-5 shrink-0 place-items-center rounded-full ring-2", visibility === o.value ? "ring-signal" : "ring-hairline-strong")}>
                {visibility === o.value && <span className="h-2.5 w-2.5 rounded-full bg-signal" />}
              </span>
              <span className="min-w-0">
                <span className="block text-[13px] font-bold text-content">{o.label}</span>
                <span className="block text-[11.5px] text-content-3">{o.hint}</span>
              </span>
            </button>
          ))}
        </div>

        {visibility === "selected" && (
          <div className="mt-2 border-t border-hairline px-2 pt-2">
            <label className="mx-1 flex h-9 items-center gap-2 rounded-full bg-sunken px-3 ring-1 ring-inset ring-hairline">
              <Search className="h-3.5 w-3.5 text-content-3" />
              <input value={find} onChange={(e) => setFind(e.target.value)} placeholder="Find a person" className="min-w-0 flex-1 bg-transparent text-[12.5px] text-content outline-none placeholder:text-content-3" />
            </label>
            <ul className="mt-1 max-h-[220px] overflow-y-auto py-1">
              <li className="flex items-center gap-2.5 rounded-xl px-2 py-2 text-[12.5px] text-content-3">
                <span className="grid h-5 w-5 place-items-center rounded-md bg-signal text-signal-on">
                  <Check className="h-3 w-3" strokeWidth={3} />
                </span>
                {state.hostName} <span className="ml-auto text-[11px]">Host · always</span>
              </li>
              {people.length === 0 && <li className="px-2 py-3 text-center text-[12px] text-content-3">No one matches.</li>}
              {people.map((p) => {
                const on = picked.has(p.id);
                return (
                  <li key={p.id}>
                    <button
                      onClick={() =>
                        setPicked((s) => {
                          const n = new Set(s);
                          if (on) n.delete(p.id);
                          else n.add(p.id);
                          return n;
                        })
                      }
                      className="flex w-full items-center gap-2.5 rounded-xl px-2 py-1.5 text-left transition-colors hover:bg-content/[0.04]"
                      aria-pressed={on}
                    >
                      <span className={cn("grid h-5 w-5 shrink-0 place-items-center rounded-md ring-[1.5px] ring-inset", on ? "bg-signal text-signal-on ring-signal" : "ring-content-3")}>
                        {on && <Check className="h-3 w-3" strokeWidth={3} />}
                      </span>
                      <Avatar name={p.name} size={24} />
                      <span className="min-w-0 flex-1 truncate text-[13px] font-semibold text-content">{p.name}</span>
                      {p.guest && <span className="text-[11px] text-content-3">Guest</span>}
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>
        )}

        <div className="flex items-center justify-end gap-2 border-t border-hairline px-4 py-3">
          <Button variant="ghost" size="sm" onClick={() => setOpen(false)}>
            Cancel
          </Button>
          <Button
            size="sm"
            disabled={!changed || busy}
            onClick={async () => {
              setBusy(true);
              const ok = await onSave(visibility, [...picked]);
              setBusy(false);
              if (ok) setOpen(false);
            }}
          >
            {busy ? "Saving…" : "Save"}
          </Button>
        </div>
      </PopoverContent>
    </Popover>
  );
}
