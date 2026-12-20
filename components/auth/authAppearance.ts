import type { SignIn } from "@clerk/nextjs";
import type { ComponentProps } from "react";

type Appearance = NonNullable<ComponentProps<typeof SignIn>["appearance"]>;

/**
 * Clerk styling for every sign-in/sign-up sub-step (Clerk's catch-all routes
 * render forgot-password, reset, verification, OTP and social auth inside
 * the same tree, so one appearance covers them all).
 *
 * The form is not a card: Clerk's card, border and footer band are removed
 * so the fields sit directly on the page, left-aligned under a plain title.
 * Fields and borders use Syntra's tokens (so they follow light and dark);
 * the primary button is the same Refined Violet as the site's. Clerk needs
 * concrete colours for its own derived shades, so `variables` comes in a day
 * and a night set. Utilities carry `!` because Clerk injects its styles
 * after ours. Each step's header and body rise in, so moving between steps
 * reads as a page turning rather than a swap.
 */

const NIGHT = {
  colorBackground: "#111116",
  colorText: "#F5F3F8",
  colorTextSecondary: "#AAA6B3",
  colorInputBackground: "#1B1A22",
  colorInputText: "#F5F3F8",
  colorNeutral: "#F5F3F8",
  colorDanger: "#EF5A4C",
  colorSuccess: "#4AC488",
  colorWarning: "#E09038",
};

const DAY = {
  colorBackground: "#F7F6FA",
  colorText: "#25222D",
  colorTextSecondary: "#777381",
  colorInputBackground: "#FFFFFF",
  colorInputText: "#25222D",
  colorNeutral: "#25222D",
  colorDanger: "#CD3C32",
  colorSuccess: "#188050",
  colorWarning: "#B05C1A",
};

const elements: Appearance["elements"] = {
  rootBox: "!w-full",
  cardBox: "!w-full !max-w-none !rounded-none !border-0 !bg-transparent !shadow-none",
  card: "!gap-7 !border-0 !bg-transparent !p-0 !shadow-none",
  logoBox: "!hidden",

  header: "auth-step !items-start !gap-2 !text-left",
  headerTitle: "!text-left !text-[28px] !font-semibold !leading-[1.15] !tracking-[-0.03em] !text-content",
  headerSubtitle: "!text-left !text-[14px] !leading-relaxed !text-content-2",
  // sub-steps ("Check your email", "Forgot password?") use these instead
  formHeaderTitle: "!text-left !text-[22px] !font-semibold !tracking-[-0.025em] !text-content",
  formHeaderSubtitle: "!text-left !text-[14px] !text-content-2",
  main: "auth-step auth-step-late !gap-5",

  socialButtons: "!gap-2",
  socialButtonsIconButton:
    "!h-11 !flex-1 !rounded-[10px] !border !border-hairline !bg-transparent transition-colors duration-150 hover:!border-hairline-strong hover:!bg-content/[0.04]",
  socialButtonsBlockButton:
    "!h-11 !rounded-[10px] !border !border-hairline !bg-transparent transition-colors duration-150 hover:!border-hairline-strong hover:!bg-content/[0.04]",
  socialButtonsBlockButtonText: "!text-[14px] !font-medium !text-content",
  dividerLine: "!bg-hairline",
  dividerText: "!text-[12px] !text-content-3",

  formFieldLabel: "!text-[13px] !font-medium !text-content-2",
  formFieldLabelRow: "!items-center",
  formFieldAction: "!text-[13px] !font-medium !text-content-2 hover:!text-content",
  formFieldInput:
    "!h-11 !rounded-[10px] !border !border-hairline !bg-sheet !px-3.5 !text-[15px] !text-content !outline-none transition-[border-color,outline-color] duration-150 placeholder:!text-content-3 autofill:!shadow-[inset_0_0_0_1000px_rgb(var(--sy-sheet))] autofill:![-webkit-text-fill-color:rgb(var(--sy-content))] hover:!border-hairline-strong focus:!border-brand focus:!outline focus:!outline-[3px] focus:!outline-offset-0 focus:!outline-brand/20",
  formFieldInputShowPasswordButton: "!text-content-3 hover:!text-content",
  formFieldHintText: "!text-[12.5px] !text-content-3",
  formFieldErrorText: "!text-[12.5px] !font-medium !text-danger",
  formFieldSuccessText: "!text-[12.5px] !font-medium !text-ok",
  formFieldWarningText: "!text-[12.5px] !font-medium !text-warn",

  formButtonPrimary:
    "mk-btn-primary !h-11 !rounded-[12px] !text-[15px] !font-medium !normal-case !tracking-normal !text-white transition-[filter,transform] duration-150 active:!translate-y-px",
  formButtonReset: "!text-[13px] !font-medium !text-content-2 hover:!text-content",
  backLink: "!text-[13px] !font-medium !text-content-2 hover:!text-content",
  backRow: "!min-h-0 !justify-start",

  // wrong password, rate limits and the like: a quiet tinted strip, not a stock alert box
  alert: "!rounded-[10px] !border !border-danger/25 !bg-danger/[0.08]",
  alertText: "!text-[13px] !font-medium !text-danger",

  identityPreview: "!rounded-[10px] !border !border-hairline !bg-sheet",
  identityPreviewText: "!text-[13.5px] !text-content-2",
  // no small violet text: links read in ink, underlined on hover
  identityPreviewEditButton: "!font-medium !text-content hover:!underline",
  formResendCodeLink: "!font-medium !text-content hover:!underline",
  otpCodeFieldInput: "!rounded-[10px] !border-hairline-strong !bg-sheet !text-content focus:!border-brand",
  badge: "!rounded-full !bg-tile !text-[11px] !font-medium !text-content-2",

  footer: "!mt-1 !border-0 !bg-transparent !bg-none !p-0 !shadow-none [&>*]:!justify-start",
  footerAction: "!justify-start !px-0",
  footerActionText: "!text-[14px] !text-content-3",
  footerActionLink: "!text-[14px] !font-medium !text-content !underline !decoration-hairline-strong !underline-offset-4 hover:!decoration-content",
};

export function authAppearance(theme: "light" | "dark"): Appearance {
  return {
    variables: {
      colorPrimary: "#7658D6",
      ...(theme === "light" ? DAY : NIGHT),
      borderRadius: "0.625rem",
      fontFamily: "var(--font-sans), system-ui, sans-serif",
      fontSize: "0.9375rem",
    },
    elements,
  };
}
