import Link from "next/link";

import { Wordmark } from "@/components/brand/DotMark";

const cols = [
  {
    title: "Product",
    links: [
      { href: "#capabilities", label: "Capabilities" },
      { href: "#how", label: "How it works" },
      { href: "#room", label: "In a meeting" },
    ],
  },
  {
    title: "Account",
    links: [
      { href: "/sign-in", label: "Sign in" },
      { href: "/sign-up", label: "Create account" },
      { href: "/dashboard", label: "Dashboard" },
    ],
  },
];

// An always-dark island, same device as the dashboard's always-dark sidebar -- a deliberate dark block, not a theme mismatch.
export default function SiteFooter() {
  return (
    <footer className="surface-dark relative overflow-hidden bg-canvas pb-10 pt-16 text-content">
      <div className="mx-auto flex max-w-[1320px] flex-col justify-between gap-10 px-5 sm:px-8 md:flex-row">
        <div className="max-w-xs">
          <Wordmark size={28} />
          <p className="mt-4 text-[14px] leading-relaxed text-content-2">Meetings that leave something behind -- recordings, decisions and follow-ups, in one place.</p>
        </div>
        <div className="flex gap-16">
          {cols.map((c) => (
            <nav key={c.title} aria-label={c.title}>
              <h3 className="text-[11px] font-bold uppercase tracking-[0.14em] text-content-3">{c.title}</h3>
              <ul className="mt-4 space-y-2.5">
                {c.links.map((l) => (
                  <li key={l.label}>
                    <Link href={l.href} className="text-[13.5px] font-semibold text-content-2 transition-colors hover:text-content">
                      {l.label}
                    </Link>
                  </li>
                ))}
              </ul>
            </nav>
          ))}
        </div>
      </div>
      <p className="mx-auto mt-14 max-w-[1320px] px-5 text-[12px] text-content-3 sm:px-8">© {new Date().getFullYear()} Syntra</p>
    </footer>
  );
}
