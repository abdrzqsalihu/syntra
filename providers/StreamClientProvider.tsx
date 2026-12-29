"use client";
import { tokenProvider } from "@/actions/stream.actions";
import Loader from "@/components/Loader";
import { displayNameOf } from "@/lib/display-name";

import { useUser } from "@clerk/nextjs";
import { StreamVideo, StreamVideoClient } from "@stream-io/video-react-sdk";
import { ReactNode, useEffect, useState } from "react";

const apiKey = process.env.NEXT_PUBLIC_STREAM_API_KEY;

export type StreamIdentity = { id: string; name: string; image?: string };

/**
 * Builds the Stream client either from the signed-in Clerk user (default --
 * every existing caller is unaffected), or from an explicit `identity` +
 * `tokenProvider`, which is how the meeting page supports an account-free
 * guest: there's no Clerk user to read in that case, so the identity has to
 * come from the caller instead.
 */
export const StreamVideoProvider = ({
  children,
  identity,
  tokenProvider: explicitTokenProvider,
}: {
  children: ReactNode;
  identity?: StreamIdentity;
  tokenProvider?: () => Promise<string>;
}) => {
  const [videoClient, setVideoClient] = useState<StreamVideoClient>();
  const { user, isLoaded } = useUser();

  const resolvedIdentity: StreamIdentity | undefined =
    identity ?? (user ? { id: user.id, name: displayNameOf(user), image: user.imageUrl } : undefined);

  useEffect(() => {
    // Without an explicit (guest) identity, wait for Clerk the way this
    // always has -- unchanged for every existing caller.
    if (!identity && !isLoaded) return;
    if (!resolvedIdentity) return;
    if (!apiKey) throw new Error("Stream API key missing");

    const client = new StreamVideoClient({
      apiKey,
      user: { id: resolvedIdentity.id, name: resolvedIdentity.name, image: resolvedIdentity.image },
      tokenProvider: explicitTokenProvider ?? tokenProvider,
    });

    setVideoClient(client);
    return () => {
      client.disconnectUser();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [resolvedIdentity?.id, isLoaded, identity]);

  if (!videoClient) return <Loader fullscreen />;

  return <StreamVideo client={videoClient}>{children}</StreamVideo>;
};

export default StreamVideoProvider;
