"use client";

import { ArrowLeft, ArrowRight } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useState, type ReactNode } from "react";

import { cancelJoinRequest, getMeetingAccess, requestToJoin } from "@/actions/meeting.actions";
import { DotMark } from "@/components/brand/DotMark";
import { StudioFrame, StudioHeader } from "@/components/studio/StudioChrome";
import { Button } from "@/components/ui/button";
import type { MeetingAccess } from "@/lib/meetingAccess";
import { useEntrance } from "@/lib/motion";

export type AccessApi = {
  get: (callId: string) => Promise<MeetingAccess>;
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

/**
 * One composition for every state of the door: the headline on the left
 * says where you stand, the right column holds the single thing you can do
 * about it. States crossfade into each other rather than swapping screens.
 */
function Door({
  stateKey,
  label,
  homeHref,
  kicker,
  title,
  body,
  mark,
  children,
}: {
  stateKey: string;
  label: string;
  homeHref: string;
  kicker: string;
  title: ReactNode;
  body: ReactNode;
  mark?: ReactNode;
  children?: ReactNode;
}) {
  const scope = useEntrance<HTMLDivElement>([stateKey]);
  return (
    <StudioFrame>
      <StudioHeader label={label} homeHref={homeHref} />
      <main className="grid flex-1 place-items-center px-4 pb-16 pt-4">
        <div ref={scope} key={stateKey} className="w-full max-w-[440px] rounded-[26px] bg-sheet p-7 text-center ring-1 ring-inset ring-hairline sm:p-8">
          <div data-enter className="mx-auto grid h-16 w-16 place-items-center rounded-full bg-tile text-content-2 ring-1 ring-inset ring-hairline">
            {mark ?? <DotMark size={30} />}
          </div>
          <p data-enter className="mt-5 text-[12px] font-semibold text-content-2">
            {kicker}
          </p>
          <h1 data-enter className="mt-1.5 text-[24px] font-bold leading-tight tracking-head text-content">
            {title}
          </h1>
          <p data-enter className="mx-auto mt-2 max-w-[22rem] text-[13.5px] leading-relaxed text-content-2">
            {body}
          </p>
          {children && (
            <div data-enter className="mt-7 flex flex-col">
              {children}
            </div>
          )}
        </div>
      </main>
    </StudioFrame>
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
  const [access, setAccess] = useState<MeetingAccess>();
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [name, setName] = useState("");

  const refresh = useCallback(async () => {
    try {
      setAccess(await api.get(callId));
      setFailed(false);
    } catch (e) {
      console.error(e);
      setFailed(true);
    }
  }, [api, callId]);

  useEffect(() => {
    refresh();
  }, [refresh]);

  // While waiting, check whether the host has answered.
  const waiting = access?.status === "pending";
  useEffect(() => {
    if (!waiting) return;
    const t = setInterval(refresh, 2000);
    return () => clearInterval(t);
  }, [waiting, refresh]);

  const homeWord = "Back to Syntra";

  if (!access) {
    if (failed)
      return (
        <Door stateKey="failed" label="The door" homeHref={homeHref} kicker="Connection" title="Couldn't check your access" body="We couldn't check whether you can come in. Your connection may have dropped for a moment.">
          <Button size="xl" className="w-full" onClick={refresh}>
            Try again
          </Button>
        </Door>
      );
    return (
      <StudioFrame>
        <StudioHeader label="The door" homeHref={homeHref} />
        <div className="grid flex-1 place-items-center" role="status" aria-label="Checking access">
          <DotMark size={40} animated className="text-content-2" />
        </div>
      </StudioFrame>
    );
  }

  if (access.status === "host" || access.status === "member") return <>{children}</>;

  if (access.status === "notfound")
    return (
      <Door
        stateKey="notfound"
        label="The door"
        homeHref={homeHref}
        kicker="No such room"
        title="Meeting not found"
        body="The link may be mistyped, or the meeting has been taken down. Check with whoever sent it."
        mark={<DotMark size={36} className="opacity-40" />}
      >
        <Button asChild size="xl" variant="secondary" className="w-full">
          <Link href={homeHref}>
            <ArrowLeft /> {homeWord}
          </Link>
        </Button>
      </Door>
    );

  if (access.status === "denied")
    return (
      <Door
        stateKey="denied"
        label={access.title}
        homeHref={homeHref}
        kicker="Request declined"
        title="Request declined"
        body={
          <>
            {access.hostName} didn&apos;t let you into <span className="text-content">{access.title}</span>. If you think that&apos;s a mistake, get in touch with them directly.
          </>
        }
        mark={<DotMark size={36} className="opacity-40" />}
      >
        <Button asChild size="xl" variant="secondary" className="w-full">
          <Link href={homeHref}>
            <ArrowLeft /> {homeWord}
          </Link>
        </Button>
      </Door>
    );

  if (access.status === "pending")
    return (
      <Door
        stateKey="pending"
        label={access.title}
        homeHref={homeHref}
        kicker="Request sent"
        title="Waiting to be let in"
        mark={<DotMark size={36} animated />}
        body={
          <span role="status">
            {access.hostName} has been told you&apos;re here. Keep this page open; you&apos;ll walk straight into <span className="text-content">{access.title}</span> the moment they let you in.
          </span>
        }
      >
        <Button
          size="xl"
          variant="secondary"
          className="w-full"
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
        </Button>
      </Door>
    );

  // status: "none". Not yet admitted -- and, for a guest, not yet named either.
  const nameMissing = requiresName && name.trim().length === 0;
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
    <Door
      stateKey="none"
      label="The door"
      homeHref={homeHref}
      kicker={`Hosted by ${access.hostName}`}
      title={access.title}
      body={`${access.hostName} lets people in one by one. Knock, and they'll see you're waiting.`}
    >
      <form onSubmit={knock} className="flex flex-col gap-3">
        {requiresName && (
          <label className="block">
            <span className="mb-2 block text-[12px] font-semibold text-content-2">Your name</span>
            <input
              autoFocus
              value={name}
              onChange={(e) => setName(e.target.value)}
              maxLength={60}
              placeholder="Your name"
              className="h-12 w-full rounded-2xl border border-hairline bg-sunken px-4 text-[15px] text-content outline-none transition-colors placeholder:text-content-3 focus:border-signal"
            />
          </label>
        )}
        <Button type="submit" size="xl" className="mt-3 w-full justify-between" disabled={busy || nameMissing}>
          {busy ? "Sending request…" : "Ask to join"}
          <ArrowRight />
        </Button>
        <Link href={homeHref} className="mt-2 inline-flex items-center justify-center gap-1.5 text-[13px] font-semibold text-content-3 hover:text-content">
          <ArrowLeft className="h-3.5 w-3.5" /> {homeWord}
        </Link>
      </form>
    </Door>
  );
}
