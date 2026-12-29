import "server-only";
import { and, eq, gt, isNull, sql } from "drizzle-orm";

import { purgeDeletedUser, softDeleteWorkspace } from "@/lib/account-lifecycle";
import { upsertUserProfile } from "@/lib/clerk-sync";
import { db } from "@/lib/db";
import { invitations, users, workspaceMembers, workspaces } from "@/lib/db/schema";
import { displayNameOf } from "@/lib/display-name";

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
};
type MembershipData = {
  organization?: { id?: string; name?: string };
  public_user_data?: { user_id?: string; identifier?: string };
  role?: string;
};

function profileFromWebhook(d: ClerkUserData) {
  const emails = d.email_addresses ?? [];
  const primary = emails.find((e) => e.id === d.primary_email_address_id) ?? emails[0];
  return {
    id: d.id,
    name: displayNameOf({
      firstName: d.first_name,
      lastName: d.last_name,
      username: d.username,
      emailAddresses: emails.map((e) => ({ emailAddress: e.email_address })),
    }),
    email: primary?.email_address ?? `${d.id}@unknown.invalid`,
    imageUrl: d.image_url ?? null,
    createdAt: d.created_at ? new Date(d.created_at) : new Date(),
  };
}

async function membershipCreated(d: MembershipData) {
  const workspaceId = d.organization?.id;
  const userId = d.public_user_data?.user_id;
  if (!workspaceId || !userId) return;
  const [ws] = await db.select({ id: workspaces.id }).from(workspaces).where(eq(workspaces.id, workspaceId));
  const [u] = await db.select({ id: users.id, email: users.email }).from(users).where(eq(users.id, userId));
  if (!ws || !u) return; // created outside Syntra, or user not synced yet: the in-app paths cover these

  // A pending Syntra invitation decides the role (Clerk's role is a placeholder).
  const email = (d.public_user_data?.identifier ?? u.email).toLowerCase();
  const [inv] = await db
    .update(invitations)
    .set({ status: "accepted", acceptedAt: new Date() })
    .where(
      and(
        eq(invitations.workspaceId, workspaceId),
        sql`lower(${invitations.email}) = ${email}`,
        eq(invitations.status, "pending"),
        gt(invitations.expiresAt, new Date())
      )
    )
    .returning({ role: invitations.role });
  const role = inv?.role ?? (d.role === "org:admin" ? "admin" : "member");
  await db.insert(workspaceMembers).values({ workspaceId, userId, role }).onConflictDoNothing();
}

async function membershipDeleted(d: MembershipData) {
  const workspaceId = d.organization?.id;
  const userId = d.public_user_data?.user_id;
  if (!workspaceId || !userId) return;
  // The owner is never removed by a Clerk-side change; ownership moves only through Syntra.
  await db
    .delete(workspaceMembers)
    .where(and(eq(workspaceMembers.workspaceId, workspaceId), eq(workspaceMembers.userId, userId), sql`${workspaceMembers.role} <> 'owner'`));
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
