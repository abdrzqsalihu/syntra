"use client";

import { Check, Download } from "lucide-react";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import { useToast } from "@/hooks/use-toast";

/**
 * Downloads an export ZIP with visible progress. Fetches rather than
 * linking, so a refusal (plan, permission, rate limit) is shown as a
 * message instead of a browser error page, and the button says when the
 * file is ready.
 */
export default function ExportButton({ href, fallbackName }: { href: string; fallbackName: string }) {
  const { toast } = useToast();
  const [state, setState] = useState<"idle" | "working" | "done">("idle");

  const run = async () => {
    if (state === "working") return;
    setState("working");
    try {
      const res = await fetch(href, { cache: "no-store" });
      if (!res.ok) {
        const body = await res.json().catch(() => null);
        const msg =
          (body && typeof body.error === "string" && body.error !== "not found" && body.error) ||
          (res.status === 404 || res.status === 403 ? "You don't have permission to export this." : res.status === 429 ? "Too many exports in the last hour. Try again later." : "The export couldn't be created. Try again in a moment.");
        toast({ title: "Export not available", description: msg, variant: "destructive" });
        setState("idle");
        return;
      }
      const blob = await res.blob();
      const name = /filename="([^"]+)"/.exec(res.headers.get("Content-Disposition") ?? "")?.[1] ?? fallbackName;
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = name;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
      setState("done");
      toast({ title: "Export downloaded", description: `${name}, ${(blob.size / 1024).toFixed(blob.size > 1024 * 1024 ? 0 : 1)} KB` });
      setTimeout(() => setState("idle"), 4000);
    } catch {
      toast({ title: "The export couldn't be downloaded", description: "Check your connection and try again.", variant: "destructive" });
      setState("idle");
    }
  };

  return (
    <Button size="sm" variant="soft" onClick={run} disabled={state === "working"} aria-live="polite">
      {state === "done" ? <Check /> : <Download />}
      {state === "working" ? "Preparing…" : state === "done" ? "Downloaded" : "Download ZIP"}
    </Button>
  );
}
