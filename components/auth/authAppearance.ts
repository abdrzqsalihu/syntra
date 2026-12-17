import type { SignIn } from "@clerk/nextjs";
import type { ComponentProps } from "react";

type Appearance = NonNullable<ComponentProps<typeof SignIn>["appearance"]>;

/**
 * Clerk styling for sign-in and sign-up. The auth pages sit on the studio
 * surface (the same dark room as the meeting), so the card is a sheet of
 * that surface: hairline edge, bold title, Electric Violet only on the one button.
 * Utilities carry `!` because Clerk injects its own styles after ours.
 */
export const authAppearance: Appearance = {
  variables: {
    colorPrimary: "#6619F4",
    colorBackground: "#1D1927",
    colorText: "#F7F5FB",
    colorTextSecondary: "rgba(247,245,251,0.66)",
    colorInputBackground: "#17141F",
    colorInputText: "#F7F5FB",
    colorNeutral: "#F7F5FB",
    colorDanger: "#EF5A4C",
    borderRadius: "0.875rem",
    fontFamily: "var(--font-sans), system-ui, sans-serif",
    fontSize: "0.9rem",
  },
  elements: {
    rootBox: "!w-full",
    cardBox: "!w-full !max-w-[420px] !shadow-none !rounded-[26px] !border !border-hairline",
    card: "!bg-sheet !shadow-none !px-8 !py-9",
    logoBox: "!hidden",
    headerTitle: "!text-[1.5rem] !font-bold !tracking-[-0.02em]",
    headerSubtitle: "!text-content-2",
    formButtonPrimary: "!h-11 !rounded-full !bg-signal !text-[14px] !font-semibold !normal-case !text-signal-on !shadow-none hover:!bg-signal/90",
    formFieldLabel: "!text-[12px] !font-semibold !text-content-2",
    formFieldInput: "!h-11 !rounded-xl !border-hairline !bg-sunken !text-[15px] focus:!border-signal",
    socialButtonsIconButton: "!h-11 !rounded-xl !border-hairline-strong !bg-transparent hover:!bg-white/[0.06]",
    socialButtonsBlockButton: "!h-11 !rounded-xl !border-hairline-strong !bg-transparent hover:!bg-white/[0.06]",
    dividerLine: "!bg-hairline",
    dividerText: "!text-[12px] !text-content-3",
    footer: "!bg-sunken !border-t !border-hairline",
    footerActionText: "!text-content-3",
    footerActionLink: "!font-medium !text-content !underline !decoration-hairline-strong !underline-offset-4 hover:!decoration-content",
    // Periwinkle, not Electric Violet: the auth surface is always dark, and Electric Violet is too dark to read as small text there.
    identityPreviewEditButton: "!text-mint",
    formResendCodeLink: "!text-mint",
    otpCodeFieldInput: "!border-hairline-strong !bg-sunken",
  },
};
