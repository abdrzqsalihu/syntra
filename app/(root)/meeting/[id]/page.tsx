"use client";
import Loader from "@/components/Loader";
import MeetingRoom from "@/components/MeetingRoom";
import AccessGate, { type AccessApi } from "@/components/meeting/AccessGate";
import MeetingSetup from "@/components/MeetingSetup";
import { Button } from "@/components/ui/button";
import { useGetCallById } from "@/hooks/useGetCallById";
import {
  cancelGuestRequest,
  getGuestAccess,
  getGuestIdentity,
  guestStreamToken,
  startGuestRequest,
} from "@/actions/guest.actions";
import StreamVideoProvider, { type StreamIdentity } from "@/providers/StreamClientProvider";
import { useUser } from "@clerk/nextjs";
import { StreamCall, StreamTheme } from "@stream-io/video-react-sdk";
import Link from "next/link";
import React, { useEffect, useState } from "react";

interface PageProps {
  params: Promise<{ id: string }>;
}

const MeetingContent = ({ id }: { id: string }) => {
  const [isSetupComplete, setIsSetupComplete] = useState(false);
  const { call, isCallLoading } = useGetCallById(id);

  if (isCallLoading)
    return (
      <div className="flex h-dvh items-center justify-center bg-ink text-white">
        <Loader />
      </div>
    );

  if (!call)
    return (
      <main className="flex h-dvh flex-col items-center justify-center gap-4 bg-ink px-6 text-center text-white">
        <h1 className="text-2xl font-bold">Meeting not found</h1>
        <p className="max-w-sm text-sm text-white/70">
          This meeting link may be incorrect, or the meeting is no longer available.
        </p>
        <Button asChild variant="accent">
          <Link href="/dashboard">Back to dashboard</Link>
        </Button>
      </main>
    );

  return (
    <main className="h-dvh w-full bg-ink">
      <StreamCall call={call}>
        <StreamTheme className="syntra-call h-full">
          {!isSetupComplete ? (
            <MeetingSetup setIsSetupComplete={setIsSetupComplete} />
          ) : (
            <MeetingRoom />
          )}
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

  if (!identity) {
    return (
      <div className="flex h-dvh items-center justify-center bg-ink">
        <Loader />
      </div>
    );
  }

  return (
    <StreamVideoProvider identity={identity} tokenProvider={() => guestStreamToken(id)}>
      <MeetingContent id={id} />
    </StreamVideoProvider>
  );
}

const Meeting = ({ params }: PageProps) => {
  // Unwrap the params Promise using React.use()
  const { id } = React.use(params);
  const { isSignedIn, isLoaded } = useUser();

  if (!isLoaded) {
    return (
      <div className="flex h-dvh items-center justify-center bg-ink">
        <Loader />
      </div>
    );
  }

  // Signed-in path: unchanged from before -- Clerk identity, Clerk-backed access checks.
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
