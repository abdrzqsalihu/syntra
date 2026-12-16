"use client";

import { ArrowUp } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { Kbd } from "@/components/ui/bits";
import { cn } from "@/lib/utils";

type Kind = "note" | "decision";

/** Inline composer at the foot of a list: grows as you write, ⌘↵ saves. */
export default function Composer({
  kind,
  placeholder,
  onSubmit,
}: {
  kind: Kind;
  placeholder: string;
  onSubmit: (body: string, kind: Kind) => Promise<boolean>;
}) {
  const [body, setBody] = useState("");
  const [busy, setBusy] = useState(false);
  const field = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    const f = field.current;
    if (!f) return;
    f.style.height = "auto";
    f.style.height = `${Math.min(220, Math.max(44, f.scrollHeight))}px`;
  }, [body]);

  const submit = async () => {
    const text = body.trim();
    if (!text || busy) return;
    setBusy(true);
    const ok = await onSubmit(text, kind);
    setBusy(false);
    if (ok) setBody("");
  };

  return (
    <div className="flex items-end gap-2 rounded-[20px] bg-sunken p-1.5 pl-4 ring-1 ring-inset ring-hairline transition-shadow focus-within:ring-signal/60">
      <textarea
        ref={field}
        rows={1}
        value={body}
        onChange={(e) => setBody(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
            e.preventDefault();
            submit();
          }
        }}
        maxLength={5000}
        placeholder={placeholder}
        aria-label={kind === "decision" ? "New decision" : "New note"}
        className="min-h-[44px] flex-1 resize-none bg-transparent py-3 text-[13.5px] leading-relaxed text-content outline-none placeholder:text-content-3"
      />
      <span className="mb-3 hidden items-center gap-1 sm:flex">
        <Kbd>⌘</Kbd>
        <Kbd>↵</Kbd>
      </span>
      <button
        onClick={submit}
        disabled={!body.trim() || busy}
        className={cn("grid h-10 w-10 shrink-0 place-items-center rounded-full bg-signal text-signal-on transition-opacity disabled:opacity-30")}
        aria-label={kind === "decision" ? "Record decision" : "Add note"}
      >
        <ArrowUp className="h-4 w-4" strokeWidth={2.2} />
      </button>
    </div>
  );
}
