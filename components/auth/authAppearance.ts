import type { SignIn } from "@clerk/nextjs";
import type { ComponentProps } from "react";

type Appearance = NonNullable<ComponentProps<typeof SignIn>["appearance"]>;

/**
 * Clerk styling for every sign-in/sign-up sub-step -- Clerk's catch-all
 * routes (`[[...sign-in]]`/`[[...sign-up]]`) render forgot-password, reset,
 * email verification, OTP and social auth all inside the same component
 * tree, so one appearance object has to cover all of them. The card is a
 * sheet of the studio surface: hairline edge, bold title, Electric Violet
 * only on the primary button. Utilities carry `!` because Clerk injects its
 * own styles after ours.
 */
export const authAppearance: Appearance = {
  variables: {
    colorPrimary: "#7658D6",
    colorBackground: "#1B1A22",
    colorText: "#F5F3F8",
    colorTextSecondary: "rgba(245,243,248,0.66)",
    colorInputBackground: "#111116",
    colorInputText: "#F5F3F8",
    colorNeutral: "#F5F3F8",
    colorDanger: "#EF5A4C",
    colorSuccess: "#4AC488",
    colorWarning: "#E0A23C",
    borderRadius: "0.875rem",
    fontFamily: "var(--font-sans), system-ui, sans-serif",
    fontSize: "0.9rem",
  },
  elements: {
    rootBox: "!w-full",
    cardBox: "!w-full !max-w-[420px] !shadow-none !rounded-[26px] !border !border-hairline",
    card: "!bg-sheet !shadow-none !px-8 !py-9",
    logoBox: "!hidden",
    header: "!gap-1.5",
    headerTitle: "!text-[1.5rem] !font-bold !tracking-[-0.02em]",
    headerSubtitle: "!text-content-2",
    // Sub-step headings (e.g. "Forgot password?", "Check your email") use these instead of headerTitle/Subtitle.
    formHeaderTitle: "!text-[1.3rem] !font-bold !tracking-[-0.02em]",
    formHeaderSubtitle: "!text-content-2",

    formButtonPrimary: "!h-11 !rounded-full !bg-signal !text-[14px] !font-semibold !normal-case !text-signal-on !shadow-none hover:!bg-signal/90",
    formButtonReset: "!text-[13px] !font-semibold !text-content-2 hover:!text-content",
    backLink: "!text-content-2 hover:!text-content",
    backRow: "!min-h-0",

    formFieldLabel: "!text-[12px] !font-semibold !text-content-2",
    formFieldLabelRow: "!items-center",
    formFieldAction: "!text-[12px] !font-semibold !text-content-2 hover:!text-content",
    formFieldInput: "!h-11 !rounded-xl !border-hairline !bg-sunken !text-[15px] transition-colors focus:!border-signal focus:!bg-sheet",
    formFieldInputShowPasswordButton: "!text-content-3 hover:!text-content",
    formFieldHintText: "!text-[12px] !text-content-3",
    formFieldErrorText: "!text-[12px] !font-medium !text-danger",
    formFieldSuccessText: "!text-[12px] !font-medium !text-ok",
    formFieldWarningText: "!text-[12px] !font-medium !text-warn",

    socialButtonsIconButton: "!h-11 !rounded-xl !border-hairline-strong !bg-transparent hover:!bg-white/[0.06]",
    socialButtonsBlockButton: "!h-11 !rounded-xl !border-hairline-strong !bg-transparent hover:!bg-white/[0.06]",
    dividerLine: "!bg-hairline",
    dividerText: "!text-[12px] !text-content-3",

    // Validation / status banners (wrong password, rate limits, etc.) -- the
    // same tonal-wash pattern as the dashboard's own error banners, not a stock alert box.
    alert: "!rounded-2xl !border-0 !bg-danger/10",
    alertText: "!text-[13px] !font-medium !text-danger",

    identityPreview: "!rounded-full !border !border-hairline !bg-sunken",
    identityPreviewText: "!text-[13px] !text-content-2",
    // Soft Violet, not Electric Violet: the auth surface is always dark, and Electric Violet is too dark to read as small text there.
    identityPreviewEditButton: "!text-brand",
    formResendCodeLink: "!text-brand",
    badge: "!rounded-full !bg-tile !text-[11px] !font-semibold !text-content-2",

    otpCodeFieldInput: "!border-hairline-strong !bg-sunken focus:!border-signal",

    footer: "!bg-sunken !border-t !border-hairline",
    footerActionText: "!text-content-3",
    footerActionLink: "!font-medium !text-content !underline !decoration-hairline-strong !underline-offset-4 hover:!decoration-content",
  },
};
