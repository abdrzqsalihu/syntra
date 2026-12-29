"use client";

import { SignIn, SignUp } from "@clerk/nextjs";
import Link from "next/link";

import { authAppearance } from "./authAppearance";
import { useResolvedTheme } from "./useResolvedTheme";

/** Clerk's sign-in, in the palette of whichever theme is on screen. */
export function AuthSignIn() {
  const theme = useResolvedTheme();
  return <SignIn appearance={authAppearance(theme)} />;
}

/** Clerk's sign-up, in the palette of whichever theme is on screen. */
export function AuthSignUp() {
  const theme = useResolvedTheme();
  return (
    <div className="flex flex-col items-center">
      <SignUp appearance={authAppearance(theme)} />
      <p className="mt-4 max-w-[340px] text-center text-[12px] leading-relaxed text-content-3">
        By creating an account you agree to the{" "}
        <Link href="/terms" className="underline underline-offset-2 hover:text-content">
          Terms
        </Link>{" "}
        and{" "}
        <Link href="/privacy" className="underline underline-offset-2 hover:text-content">
          Privacy Policy
        </Link>
        .
      </p>
    </div>
  );
}
