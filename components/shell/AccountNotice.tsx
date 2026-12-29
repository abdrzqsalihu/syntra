"use client";

import Link from "next/link";
import { useEffect, useState } from "react";

import { getAccountNotice, type AccountNoticeData } from "@/actions/billing.actions";
import { cn } from "@/lib/utils";

/** A slim, dismissible line above the page for trial status or a failed payment. Silent otherwise. */
export default function AccountNotice() {
  const [notice, setNotice] = useState<AccountNoticeData | null>(null);
  const [hidden, setHidden] = useState(false);

  useEffect(() => {
    getAccountNotice()
      .then(setNotice)
      .catch(() => {});
  }, []);

  if (!notice || hidden) return null;
  return (
    <div
      role="status"
      className={cn(
        "mx-4 mb-2 flex items-center gap-3 rounded-2xl px-4 py-2 sm:rounded-full text-[12.5px] ring-1 ring-inset sm:mx-6 lg:mx-2",
        notice.kind === "past_due" ? "bg-warn/10 text-content ring-warn/30" : "bg-brand/10 text-content ring-brand/25"
      )}
    >
      <span className="min-w-0 flex-1 sm:truncate">{notice.text}</span>
      <Link href={notice.href} className="shrink-0 font-semibold text-content hover:underline">
        {notice.action}
      </Link>
      <button type="button" onClick={() => setHidden(true)} aria-label="Dismiss" className="grid h-6 w-6 shrink-0 place-items-center rounded-full text-content-3 hover:text-content">
        ×
      </button>
    </div>
  );
}
