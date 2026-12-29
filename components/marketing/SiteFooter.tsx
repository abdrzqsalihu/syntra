import Link from "next/link";

import { Wordmark } from "@/components/brand/DotMark";

import FooterShine from "./FooterShine";
import { ThemeSegment } from "./ThemeToggle";

const cols = [
  {
    title: "The product",
    links: [
      { href: "/#lifecycle", label: "How it works" },
      { href: "/#room", label: "Video calls" },
      { href: "/#after", label: "Follow-up" },
      { href: "/#workspaces", label: "Workspaces" },
      { href: "/pricing", label: "Pricing" },
    ],
  },
  {
    title: "Your account",
    links: [
      { href: "/sign-up", label: "Create an account" },
      { href: "/sign-in", label: "Log in" },
      { href: "/dashboard", label: "Dashboard" },
    ],
  },
];

/**
 * The last part of the page, not an appendix: the promise once more in the
 * brand's own voice, the way back to every section, the appearance control
 * the app itself offers, and the wordmark set across the full width,
 * settling below the edge like the end of a sentence.
 */
export default function SiteFooter() {
  return (
    <FooterShine>
      <div className="relative mx-auto max-w-[1320px] px-5 pt-14 sm:px-8 sm:pt-16 lg:pt-20 2xl:max-w-[1440px]">
        <div className="grid gap-10 sm:gap-14 lg:grid-cols-[minmax(0,1fr)_auto] lg:gap-10">
          <div className="max-w-[420px]">
            <Wordmark size={30} />
            <p className="mk-lead mt-6">
              Video meetings for teams. Schedule calls, meet on video, and keep your notes, decisions and tasks organised in one place.
            </p>
          </div>

          <div className="grid grid-cols-2 gap-x-8 gap-y-10 sm:gap-x-24">
            {cols.map((c) => (
              <nav key={c.title} aria-label={c.title}>
                <h3 className="mk-label">{c.title}</h3>
                <ul className="mt-4 grid gap-2.5">
                  {c.links.map((l) => (
                    <li key={l.label}>
                      <Link
                        href={l.href}
                        className="group inline-flex items-center rounded text-[14px] text-content-2 transition-colors hover:text-content focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/60"
                      >
                        <span aria-hidden className="h-px w-0 bg-brand transition-[width,margin] duration-300 group-hover:mr-2 group-hover:w-3" style={{ transitionTimingFunction: "cubic-bezier(0.16,1,0.3,1)" }} />
                        {l.label}
                      </Link>
                    </li>
                  ))}
                </ul>
              </nav>
            ))}
          </div>
        </div>

        <div className="mt-14 flex flex-col-reverse items-start justify-between gap-5 border-t border-[rgb(var(--mk-line)/0.08)] py-6 sm:flex-row sm:items-center lg:mt-20">
          <p className="flex flex-wrap items-center gap-x-5 gap-y-2 text-[13px] text-content-3">
            <span>© {new Date().getFullYear()} Syntra</span>
            <Link href="/terms" className="hover:text-content">
              Terms
            </Link>
            <Link href="/privacy" className="hover:text-content">
              Privacy
            </Link>
          </p>
          <ThemeSegment />
        </div>
      </div>

    </FooterShine>
  );
}
