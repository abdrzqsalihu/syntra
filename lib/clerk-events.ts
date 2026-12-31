import "server-only";
import { and, desc, eq, gt, inArray, isNull, sql } from "drizzle-orm";

import { purgeDeletedUser, softDeleteWorkspace } from "@/lib/account-lifecycle";
import { fetchClerkUser, isClerkMember, normalizeEmail, profileFromClerkUser, upsertUserProfile, verifiedEmailsOf } from "@/lib/clerk-sync";
import { db } from "@/lib/db";
import { invitations, users, workspaceMembers, workspaces } from "@/lib/db/schema";
import { revokeWorkspaceCallsFor } from "@/lib/meetingAccess";

/**
 * Clerk webhook handling (app/api/webhooks/clerk). Runs inside the webhook
 * inbox, so each delivery is processed once and failures retry.
 *
 *   user.created / user.updated   profile mirror (+ trial evaluation on first sight)
 *   user.deleted                  account deletion (lib/account-lifecycle.ts)
 *   organizationMembership.*      workspace membership mirror
 *   organization.updated/deleted  workspace name / soft delete
 */

type ClerkEmail = { id: string; email_address: string };
type ClerkUserData = {
  id: string;
  first_name?: string | null;
  last_name?: string | null;
  username?: string | null;
  image_url?: string | null;
  email_addresses?: ClerkEmail[];
  primary_email_address_id?: string | null;
  created_at?: number;
  updated_at?: number;
};
type MembershipData = {
  organization?: { id?: string; name?: string };
  public_user_data?: { user_id?: string };
};

function profileFromWebhook(d: ClerkUserData) {
  return profileFromClerkUser({
    id: d.id,
    firstName: d.first_name ?? null,
    lastName: d.last_name ?? null,
    username: d.username ?? null,
    primaryEmailAddressId: d.primary_email_address_id ?? null,
    emailAddresses: (d.email_addresses ?? []).map((e) => ({ id: e.id, emailAddress: e.email_address })),
    imageUrl: d.image_url ?? null,
    createdAt: d.created_at ?? Date.now(),
    updatedAt: d.updated_at ?? 0,
  });
}

async function membershipCreated(d: MembershipData) {
  const workspaceId = d.organization?.id;
  const userId = d.public_user_data?.user_id;
  if (!workspaceId || !userId) return;
  const [ws] = await db.select({ id: workspaces.id }).from(workspaces).where(eq(workspaces.id, workspaceId));
  const [u] = await db.select({ id: users.id }).from(users).where(eq(users.id, userId));
  if (!ws || !u) return; // created outside Syntra, or user not synced yet: the in-app paths cover these
  // Events arrive late and out of order: one for a membership that has since ended must not bring it back.
  const clerkUser = await fetchClerkUser(userId);
  if (!clerkUser || !(await isClerkMember(userId, workspaceId))) return;

  // The Syntra invitation decides the role and whether they get in, on any address they have verified, as in
  // acceptInvitation. Clerk's role is never used: it is org:admin on every invitation, whatever role was offered.
  const verified = verifiedEmailsOf(clerkUser);
  const emails = clerkUser.emailAddresses.map((e) => normalizeEmail(e.emailAddress));
  const sent = emails.length
    ? await db
        .select()
        .from(invitations)
        .where(and(eq(invitations.workspaceId, workspaceId), inArray(sql`lower(${invitations.email})`, emails)))
        .orderBy(desc(invitations.createdAt))
    : [];
  const live = sent.find((i) => i.status === "pending" && i.expiresAt.getTime() > Date.now() && verified.includes(normalizeEmail(i.email)));
  if (!live && sent[0] && sent[0].status !== "accepted") return; // the latest one is expired, revoked, or to an unverified address

  await db.transaction(async (tx) => {
    if (live) {
      const claimed = await tx
        .update(invitations)
        .set({ status: "accepted", acceptedAt: new Date() })
        .where(and(eq(invitations.id, live.id), eq(invitations.status, "pending"), gt(invitations.expiresAt, new Date())))
        .returning({ id: invitations.id });
      if (!claimed.length) return; // accepted in the app, or revoked, a moment ago
    }
    // No invitation at all: added in Clerk's dashboard. The least access; the owner can change it.
    await tx.insert(workspaceMembers).values({ workspaceId, userId, role: live?.role ?? "member" }).onConflictDoNothing();
  });
}

async function membershipDeleted(d: MembershipData) {
  const workspaceId = d.organization?.id;
  const userId = d.public_user_data?.user_id;
  if (!workspaceId || !userId) return;
  if (await isClerkMember(userId, workspaceId)) return; // a late event: they have been added again since
  // The owner is never removed by a Clerk-side change; ownership moves only through Syntra.
  const removed = await db
    .delete(workspaceMembers)
    .where(and(eq(workspaceMembers.workspaceId, workspaceId), eq(workspaceMembers.userId, userId), sql`${workspaceMembers.role} <> 'owner'`))
    .returning({ userId: workspaceMembers.userId });
  if (removed.length) await revokeWorkspaceCallsFor(workspaceId, userId).catch((e) => console.error("revoking call access failed", workspaceId, e));
}

export async function handleClerkEvent(event: Record<string, unknown>): Promise<void> {
  const type = String(event.type ?? "");
  const data = (event.data ?? {}) as Record<string, unknown>;
  switch (type) {
    case "user.created":
    case "user.updated":
      return upsertUserProfile(db, profileFromWebhook(data as unknown as ClerkUserData));
    case "user.deleted":
      if (typeof data.id === "string") await purgeDeletedUser(data.id);
      return;
    case "organizationMembership.created":
      return membershipCreated(data as MembershipData);
    case "organizationMembership.deleted":
      return membershipDeleted(data as MembershipData);
    case "organization.updated":
      if (typeof data.id === "string" && typeof data.name === "string" && data.name.trim()) {
        await db.update(workspaces).set({ name: data.name.trim().slice(0, 80) }).where(and(eq(workspaces.id, data.id), isNull(workspaces.deletedAt)));
      }
      return;
    case "organization.deleted":
      if (typeof data.id === "string") await softDeleteWorkspace(data.id, null);
      return;
    default:
      return; // other event types are not subscribed to / not needed
  }
}
