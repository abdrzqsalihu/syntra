"use client";

import { CheckSquare, Loader2, Search as SearchIcon, Video, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";

import { searchWorkspace, type SearchResult } from "@/actions/search.actions";
import { Input } from "@/components/ui/input";

const KIND_LABEL: Record<SearchResult["kind"], string> = {
  meeting: "Meetings",
  decision: "Decisions",
  note: "Notes",
  task: "Tasks",
};
const KIND_ORDER: SearchResult["kind"][] = ["meeting", "decision", "note", "task"];

function KindIcon({ kind, size }: { kind: SearchResult["kind"]; size: number }) {
  if (kind === "meeting") return <Video size={size} />;
  if (kind === "task") return <CheckSquare size={size} />;
  return <SearchIcon size={size} />;
}

/**
 * An inline results dropdown under the search box -- deliberately not a
 * full-screen command palette. Debounced so typing doesn't fire a query per
 * keystroke; grouped by kind so a scan of the list reads as "the meetings,
 * then the decisions, then the notes" rather than a flat, mixed pile.
 */
export default function WorkspaceSearch({ workspaceId }: { workspaceId: string }) {
  const router = useRouter();
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState<"idle" | "loading" | "done" | "error">("idle");
  const [results, setResults] = useState<SearchResult[]>([]);
  const [activeIndex, setActiveIndex] = useState(0);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const requestIdRef = useRef(0);

  useEffect(() => {
    clearTimeout(debounceRef.current);
    if (!query.trim()) {
      setStatus("idle");
      setResults([]);
      return;
    }
    setStatus("loading");
    const requestId = ++requestIdRef.current;
    debounceRef.current = setTimeout(async () => {
      const res = await searchWorkspace(workspaceId, query);
      if (requestId !== requestIdRef.current) return; // a newer keystroke's request already superseded this one
      if (res.ok) {
        setResults(res.data);
        setStatus("done");
      } else {
        setResults([]);
        setStatus("error");
      }
    }, 300);
    return () => clearTimeout(debounceRef.current);
  }, [query, workspaceId]);

  useEffect(() => setActiveIndex(0), [results]);

  const reset = () => {
    setQuery("");
    setStatus("idle");
  };

  const goTo = (r: SearchResult) => {
    reset();
    if (r.meetingId) router.push(`/workspaces/${workspaceId}/meetings/${r.meetingId}`);
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Escape") {
      reset();
      return;
    }
    if (status !== "done" || results.length === 0) return;
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActiveIndex((i) => Math.min(i + 1, results.length - 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActiveIndex((i) => Math.max(i - 1, 0));
    } else if (e.key === "Enter") {
      e.preventDefault();
      const r = results[activeIndex];
      if (r) goTo(r);
    }
  };

  return (
    <div className="relative">
      <div className="relative">
        <SearchIcon size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-white/40" aria-hidden />
        <Input
          placeholder="Search meetings, notes, decisions, tasks…"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={onKeyDown}
          role="combobox"
          aria-expanded={status !== "idle"}
          className="border border-gray-900/80 bg-dark-3/80 pl-9 pr-9 focus-visible:ring-0 focus-visible:ring-offset-0"
        />
        {query && (
          <button type="button" aria-label="Clear search" onClick={reset} className="absolute right-3 top-1/2 -translate-y-1/2 text-white/40 hover:text-white">
            <X size={14} />
          </button>
        )}
      </div>

      {status !== "idle" && (
        <div className="absolute z-10 mt-2 w-full overflow-hidden rounded-lg border border-gray-900/80 bg-dark-3 shadow-xl">
          {status === "loading" && (
            <div className="flex items-center gap-2 px-4 py-3 text-sm text-white/60">
              <Loader2 size={14} className="animate-spin" aria-hidden /> Searching…
            </div>
          )}
          {status === "error" && <p className="px-4 py-3 text-sm text-white/60">Search failed. Try again.</p>}
          {status === "done" && results.length === 0 && <p className="px-4 py-3 text-sm text-white/60">No results for “{query}”.</p>}
          {status === "done" && results.length > 0 && (
            <div className="max-h-80 overflow-y-auto py-1">
              {KIND_ORDER.filter((k) => results.some((r) => r.kind === k)).map((kind) => (
                <div key={kind}>
                  <p className="px-4 pt-2 pb-1 text-[11px] font-bold uppercase tracking-wider text-white/40">{KIND_LABEL[kind]}</p>
                  {results
                    .filter((r) => r.kind === kind)
                    .map((r) => {
                      const i = results.indexOf(r);
                      return (
                        <button
                          key={`${r.kind}-${r.id}`}
                          type="button"
                          onClick={() => goTo(r)}
                          onMouseEnter={() => setActiveIndex(i)}
                          className={`flex w-full items-center gap-2.5 px-4 py-2 text-left text-sm transition-colors ${
                            i === activeIndex ? "bg-white/10" : "hover:bg-white/5"
                          }`}
                        >
                          <span className="shrink-0 text-white/50">
                            <KindIcon kind={r.kind} size={14} />
                          </span>
                          <span className="min-w-0 flex-1 truncate">{r.title}</span>
                          {r.kind === "task" && r.status && (
                            <span className={`shrink-0 text-[10px] uppercase ${r.status === "done" ? "text-white/30" : "text-white/50"}`}>
                              {r.status}
                            </span>
                          )}
                          {r.meetingTitle && r.kind !== "meeting" && (
                            <span className="shrink-0 truncate text-xs text-white/40">{r.meetingTitle}</span>
                          )}
                        </button>
                      );
                    })}
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
