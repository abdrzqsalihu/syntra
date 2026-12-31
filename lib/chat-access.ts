import "server-only";
import { currentUser } from "@clerk/nextjs/server";

import { getGuestIdentity } from "@/actions/guest.actions";
import { upsertUserFromClerk } from "@/lib/clerk-sync";
import { db } from "@/lib/db";
import { displayNameOf } from "@/lib/display-name";
import { requireMeetingContext } from "@/lib/meeting-continuity-access";
import { streamClient } from "@/lib/meetingAccess";

export type ChatActor = { id: string | null; streamId: string; name: string; kind: "user" | "guest" };

/**
 * The person asking, from the session that's already established (Clerk, or
 * the guest's own meeting-scoped cookie), never from a client-supplied id.
 */
export async function resolveActor(meetingId: string): Promise<ChatActor> {
  const clerkUser = await currentUser();
  if (clerkUser) {
    await upsertUserFromClerk(db, clerkUser);
    return { id: clerkUser.id, streamId: clerkUser.id, name: displayNameOf(clerkUser), kind: "user" };
  }
  const guest = await getGuestIdentity(meetingId);
  if (!guest) throw new Error("No session for this meeting");
  return { id: null, streamId: guest.id, name: guest.name, kind: "guest" }; // guests have no users row to key messages.author_id to
}

/**
 * Who may read and write a meeting's chat: workspace members (or a personal
 * meeting's creator), or anyone the host admitted to the call -- members and
 * guests alike. Checked on every read and write.
 */
export async function canUseChat(meetingId: string, actor: { id: string | null; streamId: string; kind: "user" | "guest" }) {
  if (actor.kind === "user" && actor.id) {
    const ok = await requireMeetingContext(db, meetingId, actor.id).then(
      () => true,
      () => false
    );
    if (ok) return true;
  }
  try {
    const res = await streamClient().video.call("default", meetingId).get({ members_limit: 100 });
    if (res.call.created_by?.id === actor.streamId) return true;
    const me = res.members.find((m) => m.user_id === actor.streamId);
    return !!me && me.role !== "pending";
  } catch {
    return false;
  }
}
