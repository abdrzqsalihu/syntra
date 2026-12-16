import type { SignIn } from "@clerk/nextjs";
import type { ComponentProps } from "react";

type Appearance = NonNullable<ComponentProps<typeof SignIn>["appearance"]>;

/**
 * Clerk styling for sign-in and sign-up. The auth pages sit on the studio
 * surface (the same dark room as the meeting), so the card is a sheet of
 * that surface: hairline edge, bold title, emerald only on the one button.
 * Utilities carry `!` because Clerk injects its own styles after ours.
 */
export const authAppearance: Appearance = {
  variables: {
    colorPrimary: "#16A878",
    colorBackground: "#1A1B1D",
    colorText: "#EDEEF0",
    colorTextSecondary: "rgba(237,238,240,0.64)",
    colorInputBackground: "#141516",
    colorInputText: "#EDEEF0",
    colorNeutral: "#EDEEF0",
    colorDanger: "#E45C59",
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
    identityPreviewEditButton: "!text-signal",
    formResendCodeLink: "!text-signal",
    otpCodeFieldInput: "!border-hairline-strong !bg-sunken",
  },
};
