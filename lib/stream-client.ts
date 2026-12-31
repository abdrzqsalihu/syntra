import "server-only";
import { StreamClient, type StreamCall } from "@stream-io/node-sdk";

export const streamClient = () => {
  const apiKey = process.env.NEXT_PUBLIC_STREAM_API_KEY;
  const apiSecret = process.env.STREAM_SECRET_KEY;
  if (!apiKey || !apiSecret) throw new Error("Stream credentials are not configured");
  // The SDK's default is 3 s, which starting a recording can exceed.
  return new StreamClient(apiKey, apiSecret, { timeout: 6000 });
};

export const streamCall = (callId: string): StreamCall => streamClient().video.call("default", callId);

/** HTTP status of a failed Stream call, or null when there was no answer (timeout, network). */
export function streamStatus(e: unknown): number | null {
  const code = (e as { metadata?: { responseCode?: unknown } } | null)?.metadata?.responseCode;
  return typeof code === "number" ? code : null;
}

/**
 * Ends one person's connection to a live call. They keep their role, so they
 * can come back if Syntra lets them. The installed SDK has no method for
 * Stream's documented kick endpoint, so this uses its request function.
 */
export async function kickFromCall(callId: string, userId: string): Promise<void> {
  const video = streamClient().video as unknown as {
    sendRequest: (method: string, url: string, path: Record<string, string>, query: undefined, body: unknown) => Promise<unknown>;
  };
  await video.sendRequest("POST", "/api/v2/video/call/{type}/{id}/kick", { type: "default", id: callId }, undefined, { user_id: userId });
}
