"use client";

import { SignIn, SignUp } from "@clerk/nextjs";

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
  return <SignUp appearance={authAppearance(theme)} />;
}
