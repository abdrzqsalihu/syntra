/**
 * Turns an audit_log row's internal action/targetType/metadata into a
 * sentence a person can read -- used by both the Audit Log (the full,
 * admin-only history) and the Recent Activity feed (a lighter, chronological
 * highlight reel), so the two never describe the same kind of event
 * differently. Never invents information the record doesn't actually have;
 * where a name can't be resolved, it falls back to the raw id/email that was
 * already stored, which is the most honest thing to show.
 */
export type AuditEntryInput = {
  action: string;
  targetType: string;
  targetId: string;
  metadata: Record<string, unknown>;
  actorName: string | null;
  targetName: string | null;
};

function capitalize(s: string): string {
  return s.length ? s[0].toUpperCase() + s.slice(1) : s;
}

export function describeAuditEntry(entry: AuditEntryInput): string {
  const actor = entry.actorName ?? "Someone";
  const target = entry.targetName ?? entry.targetId;

  switch (entry.action) {
    case "member.invite":
      // targetId is the invited email address itself -- already the most
      // human-readable identifier available, no name to resolve.
      return `${actor} invited ${entry.targetId} to the workspace`;
    case "member.remove":
      return `${actor} removed ${target} from the workspace`;
    case "member.changeRole": {
      const toRole = typeof entry.metadata.role === "string" ? capitalize(entry.metadata.role) : null;
      const fromRole = typeof entry.metadata.previousRole === "string" ? capitalize(entry.metadata.previousRole) : null;
      if (toRole && fromRole) return `${actor} changed ${target}'s role from ${fromRole} to ${toRole}`;
      if (toRole) return `${actor} changed ${target}'s role to ${toRole}`;
      return `${actor} changed ${target}'s role`;
    }
    case "member.leave":
      return `${actor} left the workspace`;
    case "workspace.transferOwnership":
      return `${actor} made ${target} the owner`;
    case "workspace.ownerTransferred":
      return `${target} became the owner after the previous owner deleted their account`;
    case "workspace.update":
      return `${actor} updated the workspace settings`;
    case "workspace.delete":
      return `${actor} deleted the workspace`;
    default:
      // An action this module doesn't know how to phrase yet -- fall back
      // to the raw record rather than guessing at a sentence.
      return `${actor} performed ${entry.action} on ${entry.targetType} ${target}`;
  }
}
