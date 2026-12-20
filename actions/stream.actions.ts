"use server";

import { currentUser } from "@clerk/nextjs/server";

import { createStreamToken } from "@/lib/stream-token";

/** The signed-in user's own Stream token -- the id always comes from the Clerk session, never the caller. */
export const tokenProvider = async () => {
  const user = await currentUser();
  if (!user) throw new Error("User is not logged in");
  return createStreamToken(user.id);
};
