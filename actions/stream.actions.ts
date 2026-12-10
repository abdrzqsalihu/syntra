"use server";

import { currentUser } from "@clerk/nextjs/server";
import { StreamClient } from "@stream-io/node-sdk";

const apiKey = process.env.NEXT_PUBLIC_STREAM_API_KEY;
const apiSecret = process.env.STREAM_SECRET_KEY;

/** Mints a Stream call token for any user id -- Clerk's or a guest's. */
export async function createStreamToken(userId: string) {
  if (!apiKey) throw new Error("No API key provided");
  if (!apiSecret) throw new Error("No API secret provided");

  const client = new StreamClient(apiKey, apiSecret);
  const exp = Math.round(new Date().getTime() / 1000) + 60 * 60;
  const issued = Math.floor(Date.now() / 1000) - 60;
  return client.createToken(userId, exp, issued);
}

export const tokenProvider = async () => {
  const user = await currentUser();
  if (!user) throw new Error("User is not logged in");
  return createStreamToken(user.id);
};
