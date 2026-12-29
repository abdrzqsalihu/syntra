import type { ReactNode } from "react";

/** A legal document: title, status line, and numbered sections at a readable measure. */
export function LegalDoc({ title, updated, children }: { title: string; updated: string; children: ReactNode }) {
  return (
    <article className="max-w-[68ch] text-[15.5px] leading-[1.65] text-content-2 [&_h2]:mb-2 [&_h2]:mt-10 [&_h2]:text-[18px] [&_h2]:font-bold [&_h2]:text-content [&_li]:mt-1.5 [&_p]:mt-3 [&_strong]:text-content [&_ul]:mt-3 [&_ul]:list-disc [&_ul]:pl-5">
      <h1 className="text-[34px] font-bold leading-tight tracking-head text-content">{title}</h1>
      <p className="mt-3 text-[13px] text-content-3">Last updated {updated}</p>
      <p className="mt-6 rounded-2xl bg-[rgb(var(--mk-line)/0.05)] p-4 text-[13.5px] text-content-2 ring-1 ring-inset ring-[rgb(var(--mk-line)/0.1)]">
        Draft for legal review. This document describes how Syntra actually works today, but it has not yet been reviewed by a lawyer, and placeholders in
        square brackets still need to be filled in before launch.
      </p>
      {children}
    </article>
  );
}
