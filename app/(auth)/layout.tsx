import { ArrowLeft } from "lucide-react";
import Link from "next/link";

import AuthSky from "@/components/auth/AuthSky";
import ThemeToggle from "@/components/marketing/ThemeToggle";

/**
 * Sign-in, sign-up, every Clerk sub-step (forgot password, reset, verify,
 * OTP) and the invitation route all render inside this layout, so it
 * persists while the form changes.
 *
 * The composition: a framed window of Syntra's sky on one side, the form on
 * the page itself on the other -- no card around it, nothing between the
 * visitor and the fields. It follows the visitor's light or dark theme; the
 * toggle is here too, and switching sweeps from the window's sun as it does
 * on the site. On phones the sky becomes a short band above the form.
 */
export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="auth-surface grid min-h-dvh bg-canvas text-content lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
      <div className="p-2 sm:p-3 lg:sticky lg:top-0 lg:h-dvh">
        <AuthSky />
      </div>

      <main className="flex flex-col px-5 pb-10 pt-3 sm:px-10 lg:min-h-dvh lg:px-14 lg:pt-6">
        <div className="flex items-center justify-between">
          <Link
            href="/"
            className="-ml-2 inline-flex h-9 items-center gap-1.5 rounded-lg px-2 text-[13.5px] font-medium text-content-2 transition-colors hover:text-content focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/60"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden /> Home
          </Link>
          <ThemeToggle />
        </div>

        <div className="mx-auto flex w-full max-w-[400px] flex-1 flex-col justify-center py-10 lg:py-16">{children}</div>
      </main>
    </div>
  );
}
