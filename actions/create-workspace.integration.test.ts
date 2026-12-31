import { and, eq } from "drizzle-orm";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import { db } from "@/lib/db";
import { users, workspaceMembers, workspaces } from "@/lib/db/schema";

/**
 * Covers the actual failure investigated here: Clerk's
 * `organizations.createOrganization` rejecting with
 * `organization_not_enabled_in_instance` when the Organizations feature
 * isn't turned on for the Clerk instance (a Clerk Dashboard setting, not a
 * Syntra bug -- see the report). `createWorkspace` must fail gracefully,
 * not crash, and must never leave a half-created workspace behind.
 */

type FakeClerkUser = {
  id: string;
  username: string;
  firstName?: string;
  lastName?: string;
  imageUrl?: string;
  emailAddresses: { emailAddress: string }[];
};

let activeUser: FakeClerkUser;
let orgCreateBehavior: "success" | "org_not_enabled" = "success";

vi.mock("@clerk/nextjs/server", () => ({
  currentUser: () => Promise.resolve(activeUser),
  clerkClient: () =>
    Promise.resolve({
      users: { getUser: () => Promise.resolve(activeUser) },
      organizations: {
        createOrganization: ({ name }: { name: string }) => {
          if (orgCreateBehavior === "org_not_enabled") {
            const err = new Error("Forbidden") as Error & { errors: unknown[]; status: number };
            err.status = 403;
            err.errors = [
              {
                code: "organization_not_enabled_in_instance",
                message: "access denied",
                longMessage:
                  "The organizations feature is not enabled for this instance. You can enable it at https://dashboard.clerk.com.",
              },
            ];
            return Promise.reject(err);
          }
          return Promise.resolve({ id: `org_${Date.now()}`, name });
        },
      },
    }),
}));

const { createWorkspace } = await import("./workspace.actions");

const run = `createws-${Date.now()}`;
const userId = `${run}-user`;
const user: FakeClerkUser = {
  id: userId,
  username: "creator",
  emailAddresses: [{ emailAddress: `${userId}@example.test` }],
};

beforeAll(() => {
  activeUser = user;
});

afterEach(async () => {
  // Belt and braces: remove anything a test did create, by created_by.
  const owned = await db.select({ id: workspaces.id }).from(workspaces).where(eq(workspaces.createdBy, userId));
  for (const w of owned) {
    await db.delete(workspaceMembers).where(eq(workspaceMembers.workspaceId, w.id));
    await db.delete(workspaces).where(eq(workspaces.id, w.id));
  }
});

afterAll(async () => {
  await db.delete(users).where(eq(users.id, userId));
});

describe("createWorkspace", () => {
  it("fails gracefully (not a crash) when Clerk Organizations isn't enabled for the instance", async () => {
    orgCreateBehavior = "org_not_enabled";
    const res = await createWorkspace({ name: "Should Not Exist" });
    expect(res).toMatchObject({ ok: false, error: "internal_error" });

    // and, critically, nothing was left behind in Postgres
    const rows = await db.select().from(workspaces).where(eq(workspaces.createdBy, userId));
    expect(rows).toHaveLength(0);
  });

  it("creates the workspace and the owner membership atomically on success", async () => {
    orgCreateBehavior = "success";
    const res = await createWorkspace({ name: "Real Workspace" });
    expect(res.ok).toBe(true);
    if (!res.ok) return;

    const [workspace] = await db.select().from(workspaces).where(eq(workspaces.id, res.data.id));
    expect(workspace?.name).toBe("Real Workspace");

    const [membership] = await db
      .select()
      .from(workspaceMembers)
      .where(and(eq(workspaceMembers.workspaceId, res.data.id), eq(workspaceMembers.userId, userId)));
    expect(membership?.role).toBe("owner");
  });

  it("rejects invalid input before ever calling Clerk", async () => {
    const res = await createWorkspace({ name: "" });
    expect(res).toMatchObject({ ok: false, error: "invalid_input" });
  });
});
