import { describe, expect, it } from "vitest";

import { describeAuditEntry } from "./activity-labels";

describe("describeAuditEntry", () => {
  it("member.invite uses the invited email directly -- there's no name to resolve", () => {
    const text = describeAuditEntry({
      action: "member.invite",
      targetType: "invitation",
      targetId: "someone@example.test",
      metadata: {},
      actorName: "Jane",
      targetName: null,
    });
    expect(text).toBe("Jane invited someone@example.test to the workspace");
  });

  it("member.remove names the removed member when resolved", () => {
    const text = describeAuditEntry({
      action: "member.remove",
      targetType: "workspace_member",
      targetId: "user_123",
      metadata: {},
      actorName: "Jane",
      targetName: "Bob",
    });
    expect(text).toBe("Jane removed Bob from the workspace");
  });

  it("member.remove falls back to the raw id if the user can't be resolved, never inventing a name", () => {
    const text = describeAuditEntry({
      action: "member.remove",
      targetType: "workspace_member",
      targetId: "user_123",
      metadata: {},
      actorName: null,
      targetName: null,
    });
    expect(text).toBe("Someone removed user_123 from the workspace");
  });

  it("member.changeRole shows from-and-to only when both are actually known", () => {
    const withBoth = describeAuditEntry({
      action: "member.changeRole",
      targetType: "workspace_member",
      targetId: "user_123",
      metadata: { role: "admin", previousRole: "member" },
      actorName: "Jane",
      targetName: "Bob",
    });
    expect(withBoth).toBe("Jane changed Bob's role from Member to Admin");

    const toOnly = describeAuditEntry({
      action: "member.changeRole",
      targetType: "workspace_member",
      targetId: "user_123",
      metadata: { role: "admin" },
      actorName: "Jane",
      targetName: "Bob",
    });
    expect(toOnly).toBe("Jane changed Bob's role to Admin");
  });

  it("an unknown action falls back to the raw record instead of guessing a sentence", () => {
    const text = describeAuditEntry({
      action: "workspace.export",
      targetType: "workspace",
      targetId: "ws_1",
      metadata: {},
      actorName: "Jane",
      targetName: null,
    });
    expect(text).toBe("Jane performed workspace.export on workspace ws_1");
  });
});
