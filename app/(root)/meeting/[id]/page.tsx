"use client";

import { useUser } from "@clerk/nextjs";
import { StreamCall, StreamTheme } from "@stream-io/video-react-sdk";
import { ArrowLeft } from "lucide-react";
import Link from "next/link";
import React, { useEffect, useState } from "react";

import {
  cancelGuestRequest,
  getGuestAccess,
  getGuestIdentity,
  guestStreamToken,
  startGuestRequest,
} from "@/actions/guest.actions";
import { resolveMeeting, type ResolvedMeeting } from "@/actions/meeting-link.actions";
import Loader from "@/components/Loader";
import AccessGate, { type AccessApi } from "@/components/meeting/AccessGate";
import JoinScreen from "@/components/meeting/JoinScreen";
import { BackgroundEffect } from "@/components/studio/Background";
import Lobby from "@/components/studio/Lobby";
import { MeetingProvider } from "@/components/studio/MeetingContext";
import Room from "@/components/studio/Room";
import { useGetCallById } from "@/hooks/useGetCallById";
import StreamVideoProvider, { type StreamIdentity } from "@/providers/StreamClientProvider";

interface PageProps {
  params: Promise<{ id: string }>;
}

/** Lobby, then room -- both inside the call, on the studio surface. */
const MeetingContent = ({ id, guest = false }: { id: string; guest?: boolean }) => {
  const [inRoom, setInRoom] = useState(false);
  const { call, isCallLoading } = useGetCallById(id);

  if (isCallLoading) return <Loader fullscreen label="Opening the meeting…" />;

  if (!call) return <Unavailable guest={guest} body="The link may be mistyped, or the meeting is no longer available." />;

  return (
    <main className="surface-studio h-dvh w-full bg-canvas">
      <StreamCall call={call}>
        <StreamTheme className="syntra-call h-full">
          <BackgroundEffect />
          {!inRoom ? <Lobby guest={guest} onJoined={() => setInRoom(true)} /> : <Room guest={guest} />}
        </StreamTheme>
      </StreamCall>
    </main>
  );
};

const guestApi: AccessApi = {
  get: getGuestAccess,
  request: (callId, name) => startGuestRequest(callId, name ?? ""),
  cancel: cancelGuestRequest,
};

/**
 * Only ever mounted once AccessGate has already confirmed the guest was
 * admitted -- by which point a guest session (and therefore an identity to
 * load) is guaranteed to exist.
 */
function GuestMeetingContent({ id }: { id: string }) {
  const [identity, setIdentity] = useState<StreamIdentity>();

  useEffect(() => {
    getGuestIdentity(id).then((g) => setIdentity(g ? { id: g.id, name: g.name } : undefined));
  }, [id]);

  if (!identity) return <Loader fullscreen label="Getting you ready…" />;

  return (
    <StreamVideoProvider identity={identity} tokenProvider={() => guestStreamToken(id)}>
      <MeetingContent id={id} guest />
    </StreamVideoProvider>
  );
}

/** A link that leads nowhere: the same composition as every other step of joining. */
function Unavailable({ guest, body }: { guest: boolean; body: string }) {
  const home = guest ? "/" : "/dashboard";
  return (
    <JoinScreen stateKey="unavailable" label="Joining" homeHref={home} tone="stop" status="Meeting not found" title="This meeting isn't available" body={body}>
      <Link
        href={home}
        className="inline-flex h-10 items-center gap-1.5 rounded-lg text-[14px] font-medium text-content-2 transition-colors hover:text-content focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/60"
      >
        <ArrowLeft className="h-4 w-4" aria-hidden /> Back to Syntra
      </Link>
    </JoinScreen>
  );
}

/**
 * /meeting/<code> -- the short public link (e.g. /meeting/abc-defg-hij).
 * The code is resolved to the internal call id here; a legacy /meeting/<id>
 * link resolves too and the address bar is quietly rewritten to the short
 * form. Resolution grants nothing: AccessGate and Stream still decide entry.
 */
const Meeting = ({ params }: PageProps) => {
  const { id: param } = React.use(params);
  const { isSignedIn, isLoaded } = useUser();
  const [resolved, setResolved] = useState<ResolvedMeeting | null | undefined>(undefined);

  useEffect(() => {
    let cancelled = false;
    resolveMeeting(param)
      .then((r) => {
        if (cancelled) return;
        setResolved(r);
        if (r?.code && r.code !== param) {
          window.history.replaceState(window.history.state, "", `/meeting/${r.code}${window.location.search}`);
        }
      })
      .catch(() => !cancelled && setResolved(null));
    return () => {
      cancelled = true;
    };
  }, [param]);

  if (!isLoaded || resolved === undefined) return <Loader fullscreen label="Finding the meeting…" />;
  if (resolved === null) return <Unavailable guest={!isSignedIn} body="Check the code in the link, or ask whoever sent it for a new one." />;

  const id = resolved.id;
  const personalParam = typeof window !== "undefined" && new URLSearchParams(window.location.search).has("personal");
  const info = { meetingId: id, code: resolved.code ?? id, isPersonal: resolved.isPersonal || personalParam, guest: !isSignedIn };

  // Signed-in path: Clerk identity, Clerk-backed access checks.
  if (isSignedIn) {
    return (
      <MeetingProvider info={info}>
        <StreamVideoProvider>
          <AccessGate callId={id}>
            <MeetingContent id={id} />
          </AccessGate>
        </StreamVideoProvider>
      </MeetingProvider>
    );
  }

  // Account-free guest path: no Clerk identity anywhere in this tree, and
  // the guest api below never touches a currentUser()-gated action, so
  // there's no path from here to any workspace resource.
  return (
    <MeetingProvider info={info}>
      <AccessGate callId={id} api={guestApi} requiresName homeHref="/">
        <GuestMeetingContent id={id} />
      </AccessGate>
    </MeetingProvider>
  );
};

export default Meeting;
