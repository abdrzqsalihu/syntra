"use client";

import { useUser } from "@clerk/nextjs";
import { ArrowLeft, ArrowRight } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";

import { cancelJoinRequest, getMeetingAccess, requestToJoin } from "@/actions/meeting.actions";
import { DotMark } from "@/components/brand/DotMark";
import { useOptionalMeetingInfo } from "@/components/studio/MeetingContext";
import { StudioFrame, StudioHeader } from "@/components/studio/StudioChrome";
import { usePolling } from "@/hooks/usePolling";
import type { MeetingAccess } from "@/lib/meetingAccess";

import JoinScreen from "./JoinScreen";
import WaitingSetup from "./WaitingSetup";

export type AccessApi = {
  // `arriving`: the link was just opened, as opposed to checking again.
  get: (callId: string, arriving?: boolean) => Promise<MeetingAccess>;
  // `name` is only used by the guest api, to create the guest identity on
  // the first request -- the signed-in api ignores it.
  request: (callId: string, name?: string) => Promise<MeetingAccess>;
  cancel: (callId: string) => Promise<void>;
};

const serverApi: AccessApi = {
  get: getMeetingAccess,
  request: requestToJoin,
  cancel: cancelJoinRequest,
};

const primary =
  "mk-btn-primary inline-flex h-12 items-center justify-center gap-2 rounded-[12px] px-6 text-[15px] font-medium text-white transition-[filter,transform,opacity] duration-150 active:translate-y-px disabled:pointer-events-none disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-signal/60 focus-visible:ring-offset-2 focus-visible:ring-offset-canvas";
const secondary =
  "inline-flex h-12 items-center justify-center gap-2 rounded-[12px] border border-hairline-strong px-6 text-[15px] font-medium text-content transition-[background-color,border-color,transform] duration-150 hover:bg-content/[0.05] active:translate-y-px disabled:pointer-events-none disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/60";

/** How long you've been waiting at the door, so the wait never feels stuck. */
function Waited() {
  const [s, setS] = useState(0);
  useEffect(() => {
    const t = setInterval(() => setS((v) => v + 1), 1000);
    return () => clearInterval(t);
  }, []);
  return (
    <span className="font-mono tabular-nums">
      {Math.floor(s / 60)}:{String(s % 60).padStart(2, "0")}
    </span>
  );
}

function HomeLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <Link href={href} className="inline-flex h-10 items-center gap-1.5 rounded-lg text-[14px] font-medium text-content-2 transition-colors hover:text-content focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/60">
      <ArrowLeft className="h-4 w-4" aria-hidden /> {children}
    </Link>
  );
}

/**
 * Only lets people who are the host or have been admitted through to the meeting.
 * This screen is guidance for the visitor; the real enforcement is Stream refusing
 * to let a non-admitted user join (see lib/meetingAccess.ts).
 */
export default function AccessGate({
  callId,
  children,
  api = serverApi,
  requiresName = false,
  homeHref = "/dashboard",
}: {
  callId: string;
  children: ReactNode;
  api?: AccessApi;
  // True for the account-free guest path: a name has to be collected before
  // the first join request can be made at all.
  requiresName?: boolean;
  homeHref?: string;
}) {
  const info = useOptionalMeetingInfo();
  const link = info?.link;
  const [access, setAccess] = useState<MeetingAccess>();
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [name, setName] = useState("");
  const { user } = useUser();

  const arriving = useRef(true);
  const refresh = useCallback(async () => {
    try {
      setAccess(await api.get(callId, arriving.current));
      arriving.current = false;
      setFailed(false);
    } catch (e) {
      console.error(e);
      setFailed(true);
    }
  }, [api, callId]);

  useEffect(() => {
    refresh();
  }, [refresh]);

  // While waiting, check whether the host has answered. Also in a hidden tab:
  // people look at something else while they wait, and should still be let in.
  usePolling(refresh, 2000, { enabled: access?.status === "pending", immediate: false, whileHidden: () => true });

  // Turned away: the host may still let them ask again.
  usePolling(refresh, 10_000, { enabled: access?.status === "denied", immediate: false });

  const homeWord = "Back to Syntra";

  if (!access) {
    if (failed)
      return (
        <JoinScreen
          stateKey="failed"
          label="Joining"
          homeHref={homeHref}
          tone="stop"
          status="Connection problem"
          title="We couldn't check your access"
          body="Your connection may have dropped for a moment. Try again, and you'll pick up where you left off."
          link={link}
        >
          <button type="button" className={`${primary} w-full sm:w-auto`} onClick={refresh}>
            Try again
          </button>
        </JoinScreen>
      );
    return (
      <StudioFrame atmosphere>
        <StudioHeader label="Joining" homeHref={homeHref} />
        <div className="flex flex-1 flex-col items-center justify-center gap-4" role="status">
          <DotMark size={36} animated className="text-content-2" />
          <p className="text-[13.5px] text-content-3">Checking the meeting…</p>
        </div>
      </StudioFrame>
    );
  }

  if (access.status === "host" || access.status === "member") return <>{children}</>;

  if (access.status === "notfound")
    return (
      <JoinScreen
        stateKey="notfound"
        label="Joining"
        homeHref={homeHref}
        tone="stop"
        status="Meeting not found"
        title="This meeting isn't available"
        body="The link may be mistyped, or the meeting has been removed. Check with whoever sent it."
        link={link}
      >
        <HomeLink href={homeHref}>{homeWord}</HomeLink>
      </JoinScreen>
    );

  if (access.status === "cancelled")
    return (
      <JoinScreen
        stateKey="cancelled"
        label={access.title}
        homeHref={homeHref}
        tone="stop"
        status="Meeting cancelled"
        title={access.title}
        body={
          access.isHost ? (
            <>You cancelled this meeting, so nobody can join it. Schedule a new one to meet again.</>
          ) : (
            <>{access.hostName} cancelled this meeting, so it can&apos;t be joined. If you still need to meet, ask them for a new link.</>
          )
        }
        link={link}
      >
        <HomeLink href={homeHref}>{homeWord}</HomeLink>
      </JoinScreen>
    );

  if (access.status === "denied")
    return (
      <JoinScreen
        stateKey="denied"
        label={access.title}
        homeHref={homeHref}
        tone="stop"
        status={access.removed ? "Removed from this meeting" : "Request declined"}
        title={access.title}
        body={
          access.removed ? (
            <>
              {access.hostName} took you out of this meeting, so you can&apos;t rejoin. If they let you ask again, you can do it from this page.
            </>
          ) : (
            <>
              {access.hostName} didn&apos;t let you in this time. If you think that&apos;s a mistake, get in touch with them directly.
            </>
          )
        }
        link={link}
      >
        <HomeLink href={homeHref}>{homeWord}</HomeLink>
      </JoinScreen>
    );

  if (access.status === "pending")
    return (
      <JoinScreen
        stateKey="pending"
        label={access.title}
        homeHref={homeHref}
        tone="waiting"
        status={
          <span role="status">
            Waiting for {access.hostName} · <Waited />
          </span>
        }
        title={access.title}
        body={
          <>
            {access.hostName} can see you&apos;re waiting. Keep this page open; you can join as soon as they let you in.
          </>
        }
        link={link}
      >
        <WaitingSetup hostName={access.hostName} name={user?.fullName || user?.username || name.trim() || "You"} />
        <button
          type="button"
          className={`${secondary} w-full sm:w-auto`}
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            try {
              await api.cancel(callId);
              await refresh();
            } finally {
              setBusy(false);
            }
          }}
        >
          {busy ? "Cancelling…" : "Cancel request"}
        </button>
      </JoinScreen>
    );

  // status: "none". Not yet admitted -- and, for a guest, not yet named either.
  // Someone coming back has already given theirs.
  const askName = requiresName && !access.returning;
  const nameMissing = askName && name.trim().length === 0;
  const knock = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (busy || nameMissing) return;
    setBusy(true);
    try {
      setAccess(await api.request(callId, name));
    } catch (err) {
      console.error(err);
      setFailed(true);
    } finally {
      setBusy(false);
    }
  };

  return (
    <JoinScreen
      stateKey="none"
      label="Joining"
      homeHref={homeHref}
      status={`Hosted by ${access.hostName}`}
      title={access.title}
      body={
        access.returning
          ? `You can ask to join again. ${access.hostName} will see you're waiting, and decides whether to let you in.`
          : requiresName
          ? `Tell ${access.hostName} who you are, and they'll let you in. You don't need an account.`
          : `${access.hostName} lets people in one at a time. Ask, and they'll see you're waiting.`
      }
      link={link}
    >
      <form onSubmit={knock} className="flex flex-col gap-3">
        {askName && (
          <label htmlFor="guest-name" className="text-[13px] font-medium text-content-2">
            Your name
          </label>
        )}
        <div className="flex flex-col gap-3 sm:flex-row">
          {askName && (
            <input
              id="guest-name"
              autoFocus
              autoComplete="name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              maxLength={60}
              placeholder="How you'll appear in the call"
              className="h-12 w-full min-w-0 rounded-[12px] border border-hairline bg-sheet sm:flex-1 px-4 text-[15px] text-content outline-none transition-[border-color,outline-color] placeholder:text-content-3 hover:border-hairline-strong focus:border-brand focus:outline focus:outline-[3px] focus:outline-brand/20"
            />
          )}
          <button type="submit" className={`${primary} ${askName ? "sm:w-auto" : "sm:self-start"} w-full`} disabled={busy || nameMissing}>
            {busy ? "Asking…" : "Ask to join"}
            <ArrowRight className="h-4 w-4" aria-hidden />
          </button>
        </div>
        <div className="mt-3">
          <HomeLink href={homeHref}>{homeWord}</HomeLink>
        </div>
      </form>
    </JoinScreen>
  );
}
