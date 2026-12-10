import { describe, expect, it } from "vitest";

import { canPerform, type WorkspaceAction, type WorkspaceRole } from "./workspace-access";

// Unit coverage of the authorization matrix itself (Technical Specification
// §Auth) -- no database involved. Every row of the matrix, both ways.
const ROLES: WorkspaceRole[] = ["owner", "admin", "member"];

describe("canPerform", () => {
  it("only an owner can delete the workspace", () => {
    expect(canPerform("owner", "workspace.delete")).toBe(true);
    expect(canPerform("admin", "workspace.delete")).toBe(false);
    expect(canPerform("member", "workspace.delete")).toBe(false);
  });

  it("only an owner can change billing", () => {
    expect(canPerform("owner", "workspace.billing")).toBe(true);
    expect(canPerform("admin", "workspace.billing")).toBe(false);
    expect(canPerform("member", "workspace.billing")).toBe(false);
  });

  it("only an owner can export workspace data", () => {
    expect(canPerform("owner", "workspace.export")).toBe(true);
    expect(canPerform("admin", "workspace.export")).toBe(false);
  });

  it("only an owner can change a member's role", () => {
    expect(canPerform("owner", "member.changeRole")).toBe(true);
    expect(canPerform("admin", "member.changeRole")).toBe(false);
    expect(canPerform("member", "member.changeRole")).toBe(false);
  });

  it("owner and admin can invite and remove members", () => {
    for (const action of ["member.invite", "member.remove"] as WorkspaceAction[]) {
      expect(canPerform("owner", action)).toBe(true);
      expect(canPerform("admin", action)).toBe(true);
      expect(canPerform("member", action)).toBe(false);
    }
  });

  it("owner and admin can read the audit log; a plain member cannot", () => {
    expect(canPerform("owner", "auditLog.read")).toBe(true);
    expect(canPerform("admin", "auditLog.read")).toBe(true);
    expect(canPerform("member", "auditLog.read")).toBe(false);
  });

  it("a plain member can perform none of the admin-level actions", () => {
    const adminActions: WorkspaceAction[] = [
      "workspace.update",
      "workspace.delete",
      "workspace.billing",
      "workspace.export",
      "member.invite",
      "member.remove",
      "member.changeRole",
      "auditLog.read",
    ];
    for (const action of adminActions) {
      if (action === "workspace.update") continue; // member cannot, but asserted separately below
      expect(canPerform("member", action)).toBe(false);
    }
  });

  it("owner and admin, but never member, can update workspace settings", () => {
    expect(canPerform("owner", "workspace.update")).toBe(true);
    expect(canPerform("admin", "workspace.update")).toBe(true);
    expect(canPerform("member", "workspace.update")).toBe(false);
  });

  it("every role/action combination is a plain boolean, never throws", () => {
    const actions: WorkspaceAction[] = [
      "workspace.update",
      "workspace.delete",
      "workspace.billing",
      "workspace.export",
      "member.invite",
      "member.remove",
      "member.changeRole",
      "auditLog.read",
    ];
    for (const role of ROLES) {
      for (const action of actions) {
        expect(() => canPerform(role, action)).not.toThrow();
      }
    }
  });
});
