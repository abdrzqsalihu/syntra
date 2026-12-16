import "server-only";
import { StreamClient } from "@stream-io/node-sdk";

/**
 * Mints a Stream token for a user id. Server-internal only: the id must come
 * from an authenticated session (Clerk, or the signed guest cookie), never
 * from the client. This used to be exported from a "use server" file, which
 * let anyone mint a token for any id -- including a meeting's host.
 */
export function createStreamToken(userId: string) {
  const apiKey = process.env.NEXT_PUBLIC_STREAM_API_KEY;
  const apiSecret = process.env.STREAM_SECRET_KEY;
  if (!apiKey) throw new Error("No API key provided");
  if (!apiSecret) throw new Error("No API secret provided");

  const client = new StreamClient(apiKey, apiSecret);
  const exp = Math.round(Date.now() / 1000) + 60 * 60;
  const issued = Math.floor(Date.now() / 1000) - 60;
  return client.createToken(userId, exp, issued);
}
