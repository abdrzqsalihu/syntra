"use client";

import { useSignIn, useSignUp } from "@clerk/nextjs";
import { isClerkAPIResponseError } from "@clerk/nextjs/errors";
import { CheckCircle2, XCircle } from "lucide-react";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";

import { acceptInvitation, type AcceptInvitationErrorCode } from "@/actions/workspace.actions";
import { DotMark } from "@/components/brand/DotMark";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

/**
 * Consumes Clerk's organization-invitation ticket (`__clerk_ticket` /
 * `__clerk_status`, appended to the redirectUrl we pass in inviteMember) and
 * then hands off to Syntra's own `acceptInvitation`, which is the only thing
 * that actually creates the workspace_members row. The `invitationId` query
 * param is just a lookup key for that call -- it proves nothing on its own.
 *
 * Uses Clerk's classic, stable ticket-strategy API (`signIn.create` /
 * `signUp.create` with `strategy: "ticket"`), confirmed against the
 * installed `@clerk/types` -- not the experimental Future API.
 */
export default function AcceptInviteClient() {
  const router = useRouter();
  const params = useSearchParams();
  const { isLoaded: signInLoaded, signIn, setActive: setActiveFromSignIn } = useSignIn();
  const { isLoaded: signUpLoaded, signUp, setActive: setActiveFromSignUp } = useSignUp();

  const invitationId = params.get("invitationId");
  const ticket = params.get("__clerk_ticket");
  const status = params.get("__clerk_status");

  type ViewState =
    | { kind: "working" }
    | { kind: "needs_profile" }
    | { kind: "success"; workspaceId: string }
    | {
        kind: "error";
        code: AcceptInvitationErrorCode | "missing_ticket" | "clerk_error";
        workspaceId?: string;
        detail?: string;
      };

  // Clerk's actual validation failure (e.g. which field it rejected and why)
  // only exists in this response -- it's a direct browser-to-Clerk request
  // that never touches our server, so no server log captures it otherwise.
  const describeClerkFailure = (e: unknown): string | undefined => {
    console.error("Clerk ticket flow failed", e);
    if (isClerkAPIResponseError(e)) {
      return e.errors.map((er) => er.longMessage ?? er.message).join(" ");
    }
    return undefined;
  };

  const [view, setView] = useState<ViewState>({ kind: "working" });
  const [form, setForm] = useState({ username: "", password: "" });
  const [submitting, setSubmitting] = useState(false);
  const attempted = useRef(false);

  const finish = async () => {
    if (!invitationId) {
      setView({ kind: "error", code: "missing_ticket" });
      return;
    }
    const res = await acceptInvitation(invitationId);
    if (res.ok) {
      setView({ kind: "success", workspaceId: res.data.workspaceId });
      router.replace(`/workspaces/${res.data.workspaceId}`);
    } else {
      setView({ kind: "error", code: res.error, workspaceId: res.workspaceId });
    }
  };

  useEffect(() => {
    if (attempted.current) return;
    if (!invitationId || !ticket || !status) {
      setView({ kind: "error", code: "missing_ticket" });
      return;
    }
    if (status === "complete") {
      attempted.current = true;
      void finish();
      return;
    }
    if (status === "sign_in") {
      if (!signInLoaded) return;
      attempted.current = true;
      (async () => {
        try {
          const result = await signIn.create({ strategy: "ticket", ticket });
          if (result.status === "complete") {
            await setActiveFromSignIn({ session: result.createdSessionId });
            await finish();
          } else {
            console.error("signIn.create({ strategy: 'ticket' }) did not complete", result);
            setView({ kind: "error", code: "clerk_error" });
          }
        } catch (e) {
          setView({ kind: "error", code: "clerk_error", detail: describeClerkFailure(e) });
        }
      })();
      return;
    }
    if (status === "sign_up") {
      if (!signUpLoaded) return;
      setView({ kind: "needs_profile" });
      return;
    }
    setView({ kind: "error", code: "missing_ticket" });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [invitationId, ticket, status, signInLoaded, signUpLoaded]);

  const submitSignUp = async () => {
    if (!ticket || !signUpLoaded) return;
    setSubmitting(true);
    try {
      // Name attributes aren't a valid parameter for this Clerk instance's
      // sign-up (verified from a live 422 body: "first_name is not a valid
      // parameter for this request"). Its actual requiredFields are
      // username, password and email_address (the last supplied by the
      // ticket) -- confirmed from a live missing_requirements response.
      const result = await signUp.create({
        strategy: "ticket",
        ticket,
        username: form.username.trim() || undefined,
        password: form.password || undefined,
      });
      if (result.status === "complete") {
        await setActiveFromSignUp({ session: result.createdSessionId });
        setView({ kind: "working" });
        await finish();
      } else {
        // e.g. "missing_requirements" -- result.missingFields / .unverifiedFields
        // name exactly what Clerk still wants; logged so it's visible without
        // digging through the Network tab.
        console.error("signUp.create({ strategy: 'ticket' }) did not complete", result);
        setView({
          kind: "error",
          code: "clerk_error",
          detail: result.missingFields?.length ? `Still missing: ${result.missingFields.join(", ")}` : undefined,
        });
      }
    } catch (e) {
      setView({ kind: "error", code: "clerk_error", detail: describeClerkFailure(e) });
    } finally {
      setSubmitting(false);
    }
  };

  if (view.kind === "working") {
    return (
      <Card title="Joining the workspace" icon={<DotMark size={28} animated className="text-content-2" />}>
        <p role="status" className="text-[14px] leading-relaxed text-content-2">Checking your invitation. This only takes a moment.</p>
      </Card>
    );
  }

  if (view.kind === "needs_profile") {
    return (
      <Card title="Finish setting up your account">
        <p className="-mt-2 text-[14px] leading-relaxed text-content-2">Pick a username and password. Your email comes from the invitation.</p>
        <form
          className="flex w-full flex-col gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (!submitting && form.username.trim() && form.password) void submitSignUp();
          }}
        >
          <label className="flex flex-col gap-2">
            <span className="text-[13px] font-medium text-content-2">Username</span>
            <Input
              autoComplete="username"
              autoFocus
              value={form.username}
              onChange={(e) => setForm((f) => ({ ...f, username: e.target.value }))}
              className="h-11 rounded-[10px] bg-sheet"
            />
          </label>
          <label className="flex flex-col gap-2">
            <span className="text-[13px] font-medium text-content-2">Password</span>
            <Input
              type="password"
              autoComplete="new-password"
              value={form.password}
              onChange={(e) => setForm((f) => ({ ...f, password: e.target.value }))}
              className="h-11 rounded-[10px] bg-sheet"
            />
          </label>
          <button
            type="submit"
            disabled={submitting || !form.username.trim() || !form.password}
            className="mk-btn-primary mt-1 inline-flex h-11 w-full items-center justify-center rounded-[12px] text-[15px] font-medium text-white transition-[filter,transform,opacity] active:translate-y-px disabled:opacity-50"
          >
            {submitting ? "Creating your account…" : "Join workspace"}
          </button>
        </form>
      </Card>
    );
  }

  if (view.kind === "success") {
    return (
      <Card title="You're in" icon={<CheckCircle2 className="text-ok" size={28} strokeWidth={1.5} aria-hidden />}>
        <p role="status" className="text-[14px] leading-relaxed text-content-2">Taking you to the workspace…</p>
      </Card>
    );
  }

  const { title, body, action } = describeError(view.code, view.workspaceId, router);
  return (
    <Card title={title} icon={<XCircle className="text-content-3" size={28} strokeWidth={1.5} aria-hidden />}>
      <p className="text-[14px] leading-relaxed text-content-2">{body}</p>
      {view.detail && <p className="font-mono text-[11.5px] leading-relaxed text-content-3">{view.detail}</p>}
      {action}
    </Card>
  );
}

function describeError(
  code: AcceptInvitationErrorCode | "missing_ticket" | "clerk_error",
  workspaceId: string | undefined,
  router: ReturnType<typeof useRouter>
) {
  switch (code) {
    case "already_accepted":
      return {
        title: "Already accepted",
        body: "You've already joined this workspace.",
        action: workspaceId ? (
          <Button onClick={() => router.replace(`/workspaces/${workspaceId}`)}>
            Go to workspace
          </Button>
        ) : null,
      };
    case "expired":
      return {
        title: "Invitation expired",
        body: "This invitation link has expired. Ask whoever invited you to send a new one.",
        action: null,
      };
    case "revoked":
      return {
        title: "Invitation revoked",
        body: "This invitation is no longer valid.",
        action: null,
      };
    case "email_mismatch":
      return {
        title: "Wrong account",
        body: "This invitation was sent to a different email address. Sign in with that address and try the link again.",
        action: null,
      };
    case "clerk_error":
    case "internal_error":
      return {
        title: "Something went wrong",
        body: "We couldn't complete this invitation just now. Please try again.",
        action: (
          <Button onClick={() => window.location.reload()}>
            Try again
          </Button>
        ),
      };
    default:
      return {
        title: "Invitation not found",
        body: "This invitation link is invalid or no longer available.",
        action: null,
      };
  }
}

/** Same voice as the Clerk steps beside it: no card, left-aligned, a plain title, one action. */
function Card({
  title,
  icon,
  children,
}: {
  title?: string;
  icon?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <div className="auth-step flex w-full flex-col items-start gap-5 text-left">
      {icon}
      {title && <h1 className="text-[28px] font-semibold leading-[1.15] tracking-[-0.03em] text-content">{title}</h1>}
      {children}
    </div>
  );
}
