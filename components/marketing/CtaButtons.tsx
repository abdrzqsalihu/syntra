import { auth } from "@clerk/nextjs/server";
import { ArrowUpRight } from "lucide-react";
import Link from "next/link";

import { cn } from "@/lib/utils";

type Tone = "signal" | "contrast";

const primary: Record<Tone, string> = {
  signal: "bg-signal text-signal-on hover:bg-signal/90",
  contrast: "bg-content text-canvas hover:bg-content/90",
};

export default async function CtaButtons({ tone = "signal" }: { tone?: Tone }) {
  // Read on the server so the buttons are in the first HTML rather than waiting for Clerk in the browser.
  const { userId } = await auth();
  const signedIn = !!userId;
  const pill = cn("group inline-flex h-12 items-center gap-2 rounded-full pl-6 pr-5 text-[15px] font-bold transition-colors", primary[tone]);
  const ghost = "text-[14.5px] font-semibold text-content-2 transition-colors hover:text-content";

  return (
    <div className="flex flex-wrap items-center gap-x-7 gap-y-4">
      {signedIn ? (
        <Link href="/dashboard" className={pill}>
          Open dashboard
          <ArrowUpRight size={18} aria-hidden className="transition-transform duration-200 group-hover:translate-x-0.5 group-hover:-translate-y-0.5" />
        </Link>
      ) : (
        <>
          <Link href="/sign-up" className={pill}>
            Start a meeting
            <ArrowUpRight size={18} aria-hidden className="transition-transform duration-200 group-hover:translate-x-0.5 group-hover:-translate-y-0.5" />
          </Link>
          <Link href="/sign-in" className={ghost}>
            Sign in
          </Link>
        </>
      )}
    </div>
  );
}
