import Link from "next/link";

import { Wordmark } from "@/components/brand/DotMark";

/** Terms and Privacy: a quiet reading layout, outside the landing page's choreography. */
export default function LegalLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="mk min-h-dvh text-content">
      <header className="mx-auto flex max-w-[760px] items-center justify-between px-5 py-6">
        <Link href="/" aria-label="Syntra home">
          <Wordmark size={26} />
        </Link>
        <nav className="flex gap-4 text-[13.5px] text-content-2">
          <Link href="/terms" className="hover:text-content">
            Terms
          </Link>
          <Link href="/privacy" className="hover:text-content">
            Privacy
          </Link>
        </nav>
      </header>
      <main className="mx-auto max-w-[760px] px-5 pb-24">{children}</main>
    </div>
  );
}
