"use server";

import { currentUser } from "@clerk/nextjs/server";
import { eq } from "drizzle-orm";

import { upsertUserFromClerk } from "@/lib/clerk-sync";
import { db } from "@/lib/db";
import { users } from "@/lib/db/schema";

async function requireUser() {
  const u = await currentUser();
  if (!u) throw new Error("You need to be signed in");
  await upsertUserFromClerk(db, u);
  return u;
}

/**
 * The only email preference Syntra exposes right now: meeting-related
 * emails (reminders, missed-meeting, recording-ready). Deliberately not a
 * whole preferences platform -- security/account email from Clerk is
 * unaffected and can't be disabled here.
 */
export async function getMeetingEmailsEnabled(): Promise<boolean> {
  const user = await requireUser();
  const [row] = await db.select({ preferences: users.preferences }).from(users).where(eq(users.id, user.id));
  return row?.preferences?.meetingEmails !== false;
}

export async function setMeetingEmailsEnabled(enabled: boolean): Promise<void> {
  const user = await requireUser();
  const [row] = await db.select({ preferences: users.preferences }).from(users).where(eq(users.id, user.id));
  await db
    .update(users)
    .set({ preferences: { ...(row?.preferences ?? {}), meetingEmails: enabled }, updatedAt: new Date() })
    .where(eq(users.id, user.id));
}
