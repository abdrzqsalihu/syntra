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
import { DotMark } from "@/components/brand/DotMark";
import Loader from "@/components/Loader";
import AccessGate, { type AccessApi } from "@/components/meeting/AccessGate";
import Lobby from "@/components/studio/Lobby";
import Room from "@/components/studio/Room";
import { StudioFrame, StudioHeader } from "@/components/studio/StudioChrome";
import { Button } from "@/components/ui/button";
import { useGetCallById } from "@/hooks/useGetCallById";
import StreamVideoProvider, { type StreamIdentity } from "@/providers/StreamClientProvider";

interface PageProps {
  params: Promise<{ id: string }>;
}

/** Lobby, then room -- both inside the call, on the studio surface. */
const MeetingContent = ({ id, guest = false }: { id: string; guest?: boolean }) => {
  const [inRoom, setInRoom] = useState(false);
  const { call, isCallLoading } = useGetCallById(id);

  if (isCallLoading) return <Loader fullscreen label="Finding the room" />;

  if (!call)
    return (
      <StudioFrame>
        <StudioHeader label="Meeting" homeHref={guest ? "/" : "/dashboard"} />
        <main className="grid flex-1 place-items-center px-4 pb-16">
          <div className="w-full max-w-[440px] rounded-[26px] bg-sheet p-8 text-center ring-1 ring-inset ring-hairline">
            <DotMark size={34} className="mx-auto text-content-3" />
            <h1 className="mt-5 text-[24px] font-bold tracking-head">Meeting not found</h1>
            <p className="mt-2 text-[13.5px] leading-relaxed text-content-2">The link may be mistyped, or the meeting is no longer available.</p>
            <Button asChild size="lg" variant="soft" className="mt-6">
              <Link href={guest ? "/" : "/dashboard"}>
                <ArrowLeft /> Back to Syntra
              </Link>
            </Button>
          </div>
        </main>
      </StudioFrame>
    );

  return (
    <main className="surface-studio h-dvh w-full bg-canvas">
      <StreamCall call={call}>
        <StreamTheme className="syntra-call h-full">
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

  if (!identity) return <Loader fullscreen />;

  return (
    <StreamVideoProvider identity={identity} tokenProvider={() => guestStreamToken(id)}>
      <MeetingContent id={id} guest />
    </StreamVideoProvider>
  );
}

const Meeting = ({ params }: PageProps) => {
  const { id } = React.use(params);
  const { isSignedIn, isLoaded } = useUser();

  if (!isLoaded) return <Loader fullscreen />;

  // Signed-in path: Clerk identity, Clerk-backed access checks.
  if (isSignedIn) {
    return (
      <StreamVideoProvider>
        <AccessGate callId={id}>
          <MeetingContent id={id} />
        </AccessGate>
      </StreamVideoProvider>
    );
  }

  // Account-free guest path: no Clerk identity anywhere in this tree, and
  // the guest api below never touches a currentUser()-gated action, so
  // there's no path from here to any workspace resource.
  return (
    <AccessGate callId={id} api={guestApi} requiresName homeHref="/">
      <GuestMeetingContent id={id} />
    </AccessGate>
  );
};

export default Meeting;
