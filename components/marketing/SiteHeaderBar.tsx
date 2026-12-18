"use client";

import Link from "next/link";
import { useEffect, useState } from "react";

import { Wordmark } from "@/components/brand/DotMark";
import { cn } from "@/lib/utils";

const links = [
  { href: "#capabilities", label: "Capabilities" },
  { href: "#how", label: "How it works" },
  { href: "#room", label: "In a meeting" },
];

/** Client part of the header (scroll state). Whether the visitor is signed in is decided on the server and passed in. */
export default function SiteHeaderBar({ signedIn }: { signedIn: boolean }) {
  const [scrolled, setScrolled] = useState(false);
  useEffect(() => {
    const on = () => setScrolled(window.scrollY > 24);
    on();
    window.addEventListener("scroll", on, { passive: true });
    return () => window.removeEventListener("scroll", on);
  }, []);

  return (
    <header className={cn("fixed inset-x-0 top-0 z-50 border-b transition-colors duration-300", scrolled ? "border-hairline bg-canvas/90 backdrop-blur-md" : "border-transparent bg-transparent")}>
      <div className="mx-auto flex h-16 max-w-[1320px] items-center justify-between px-5 sm:px-8">
        <Link href="/" aria-label="Syntra home">
          <Wordmark size={30} />
        </Link>
        <nav aria-label="Primary" className="hidden items-center gap-8 md:flex">
          {links.map((l) => (
            <a key={l.href} href={l.href} className="text-[13.5px] font-semibold text-content-2 transition-colors hover:text-content">
              {l.label}
            </a>
          ))}
        </nav>
        <div className="flex items-center gap-5">
          {signedIn ? (
            <Link href="/dashboard" className="rounded-full bg-signal px-5 py-2 text-[13.5px] font-bold text-signal-on transition-colors hover:bg-signal/90">
              Open dashboard
            </Link>
          ) : (
            <>
              <Link href="/sign-in" className="hidden text-[13.5px] font-semibold text-content-2 transition-colors hover:text-content sm:block">
                Sign in
              </Link>
              <Link href="/sign-up" className="rounded-full bg-signal px-5 py-2 text-[13.5px] font-bold text-signal-on transition-colors hover:bg-signal/90">
                Get started
              </Link>
            </>
          )}
        </div>
      </div>
    </header>
  );
}
