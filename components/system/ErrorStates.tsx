"use client";

import { AlertTriangle } from "lucide-react";
import Link from "next/link";
import { useEffect } from "react";

import { DotMark } from "@/components/brand/DotMark";
import { Empty, Panel } from "@/components/ui/bits";
import { Button } from "@/components/ui/button";

/** Sends a boundary-caught error to /api/monitoring/client-error once. Best effort. */
export function useReportError(error: unknown) {
  useEffect(() => {
    const e = error instanceof Error ? error : new Error(String(error));
    const digest = (e as Error & { digest?: string }).digest;
    const body = JSON.stringify({ message: e.message.slice(0, 2000), digest, path: window.location.pathname, stack: e.stack?.slice(0, 8000) });
    fetch("/api/monitoring/client-error", { method: "POST", headers: { "Content-Type": "application/json" }, body, keepalive: true }).catch(() => {});
  }, [error]);
}

function digestOf(error: unknown) {
  return error instanceof Error ? (error as Error & { digest?: string }).digest : undefined;
}

/** A whole-page state outside the app shell (landing, sign-in, joining, unknown URLs). */
export function PageState({
  title,
  body,
  reference,
  children,
}: {
  title: string;
  body: string;
  reference?: string;
  children: React.ReactNode;
}) {
  return (
    <main className="flex min-h-dvh items-center bg-canvas px-5 py-16 sm:px-8">
      <div className="mx-auto w-full max-w-[540px]">
        <Link href="/" className="inline-flex items-center gap-2 text-[14px] font-semibold text-content" aria-label="Syntra home">
          <DotMark size={22} /> Syntra
        </Link>
        <h1 className="mt-10 text-balance text-[clamp(2rem,6vw,2.75rem)] font-semibold leading-[1.05] tracking-[-0.035em] text-content">{title}</h1>
        <p className="mt-4 max-w-[44ch] text-[15px] leading-relaxed text-content-2">{body}</p>
        <div className="mt-9 flex flex-wrap gap-2 border-t border-hairline pt-7">{children}</div>
        {reference && <p className="mt-6 font-mono text-[12px] text-content-3">Reference: {reference}</p>}
      </div>
    </main>
  );
}

export function PageError({ error, retry }: { error: unknown; retry: () => void }) {
  useReportError(error);
  return (
    <PageState
      title="Something went wrong"
      body="This page didn't load properly. Trying again usually fixes it. If it keeps happening, tell us the reference below."
      reference={digestOf(error)}
    >
      <Button onClick={() => retry()}>Try again</Button>
      <Button asChild variant="soft">
        <Link href="/">Go to Syntra</Link>
      </Button>
    </PageState>
  );
}

export function PageNotFound() {
  return (
    <PageState title="This page doesn't exist" body="The link may be mistyped or out of date. If someone sent it to you, ask them for a new one.">
      <Button asChild>
        <Link href="/">Go to Syntra</Link>
      </Button>
      <Button asChild variant="soft">
        <Link href="/dashboard">Dashboard</Link>
      </Button>
    </PageState>
  );
}

/** Inside the signed-in shell: same panel language as the shell's own not-found. */
export function ShellError({ error, retry }: { error: unknown; retry: () => void }) {
  useReportError(error);
  const reference = digestOf(error);
  return (
    <Panel className="mx-auto mt-10 max-w-[560px]">
      <Empty
        icon={<AlertTriangle />}
        title="This page didn't load"
        body={`Something went wrong on our side. Your meetings and notes are safe.${reference ? ` Reference: ${reference}` : ""}`}
        actions={
          <>
            <Button onClick={() => retry()}>Try again</Button>
            <Button asChild variant="soft">
              <Link href="/dashboard">Go to dashboard</Link>
            </Button>
          </>
        }
        className="py-14"
      />
    </Panel>
  );
}

