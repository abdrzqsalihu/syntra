import { auth } from "@clerk/nextjs/server";
import { ArrowDown, ArrowRight } from "lucide-react";
import Link from "next/link";

/**
 * The page's primary action and a quiet secondary. Signed-in visitors go
 * straight to their dashboard. Read on the server so the buttons are in the
 * first HTML rather than waiting for Clerk in the browser.
 */
export default async function CtaButtons({ secondary }: { secondary?: { href: string; label: string; down?: boolean } }) {
  const { userId } = await auth();

  return (
    <div className="flex flex-col items-stretch gap-3 sm:flex-row sm:items-center sm:justify-center">
      <Link
        href={userId ? "/dashboard" : "/sign-up"}
        className="mk-btn-primary group inline-flex h-11 items-center justify-center gap-2 rounded-[12px] px-6 text-[15px] font-medium text-white sm:h-12 sm:text-[15.5px] transition-[filter,transform] duration-200 active:translate-y-px focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-signal/60 focus-visible:ring-offset-2 focus-visible:ring-offset-canvas"
      >
        {userId ? "Open your dashboard" : "Start a meeting"}
        <ArrowRight className="h-4 w-4 transition-transform duration-200 ease-enter group-hover:translate-x-0.5" aria-hidden />
      </Link>
      {secondary && (
        <a
          href={secondary.href}
          className="group inline-flex h-11 items-center justify-center gap-2.5 rounded-[12px] border border-[rgb(var(--mk-line)/0.14)] bg-[rgb(var(--mk-card))] px-6 text-[15px] font-medium sm:h-12 sm:text-[15.5px] text-content transition-[background-color,border-color,transform] duration-200 hover:border-[rgb(var(--mk-line)/0.22)] hover:bg-[rgb(var(--mk-frame))] active:translate-y-px focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/60 focus-visible:ring-offset-2 focus-visible:ring-offset-canvas"
        >
          {secondary.label}
          {secondary.down && (
            <span className="grid h-6 w-6 place-items-center rounded-full bg-[rgb(var(--mk-line)/0.06)] transition-transform duration-200 ease-enter group-hover:translate-y-0.5">
              <ArrowDown className="h-3.5 w-3.5" aria-hidden />
            </span>
          )}
        </a>
      )}
    </div>
  );
}
