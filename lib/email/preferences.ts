import "server-only";

import { eq } from "drizzle-orm";

import { db } from "@/lib/db";
import { users } from "@/lib/db/schema";

/**
 * Used by background processors (the reminder/missed-meeting cron, the
 * recording-ready webhook hook) that act on an arbitrary userId, not the
 * signed-in caller -- unlike actions/user-preferences.actions.ts, which is
 * for the user managing their own setting.
 */
export async function shouldSendMeetingEmails(userId: string): Promise<boolean> {
  const [row] = await db.select({ preferences: users.preferences }).from(users).where(eq(users.id, userId));
  return row?.preferences?.meetingEmails !== false;
}
