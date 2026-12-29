/**
 * Plain-text wording and destinations for notifications, shared by web push
 * (server) and the notification tray (client) for the types the tray has no
 * custom rendering for. No server-only imports: used on both sides.
 */
type Payload = Record<string, unknown>;

const s = (v: unknown, fallback: string) => (typeof v === "string" && v.trim() ? v : fallback);

function when(iso: unknown): string {
  if (typeof iso !== "string") return "";
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "" : d.toLocaleString(undefined, { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
}

export function notificationText(type: string, p: Payload): string {
  switch (type) {
    case "workspace_invite_accepted":
      return `${s(p.email, "Someone")} joined your workspace`;
    case "task_assigned":
      return `You were given "${s(p.title, "a task")}"`;
    case "task_updated":
      return `"${s(p.title, "A task")}" was marked ${p.status === "done" ? "done" : "open"}`;
    case "new_note":
      return `A note was added to ${s(p.meetingTitle, "a meeting")}`;
    case "new_decision":
      return `A decision was recorded in ${s(p.meetingTitle, "a meeting")}`;
    case "meeting_reminder":
      return `${s(p.meetingTitle, "A meeting")} starts soon`;
    case "meeting_missed":
      return `You missed ${s(p.meetingTitle, "a meeting")}`;
    case "recording_ready":
      return `The recording of ${s(p.meetingTitle, "a meeting")} is ready`;
    case "recording_expiring":
      return `The recording of ${s(p.meetingTitle, "a meeting")} will be deleted ${when(p.expiresAt) ? `on ${when(p.expiresAt)}` : "soon"}`;
    case "invitation_received":
      return `You were invited to ${s(p.workspaceName, "a workspace")}. Check your email to accept.`;
    case "new_message": {
      const count = typeof p.count === "number" ? p.count : 1;
      return `${s(p.senderName, "Someone")} ${count > 1 ? `and others sent ${count} messages` : "sent a message"} in ${s(p.meetingTitle, "a meeting")}`;
    }
    case "meeting_invitation":
      return `${s(p.inviterName, "Someone")} invited you to ${s(p.meetingTitle, "a meeting")}${when(p.scheduledAt) ? `, ${when(p.scheduledAt)}` : ""}`;
    case "meeting_updated":
      return `${s(p.meetingTitle, "A meeting")} moved to ${when(p.scheduledAt) || "a new time"}`;
    case "meeting_cancelled":
      return `${s(p.meetingTitle, "A meeting")} was cancelled`;
    case "trial_ending":
      return `Your Syntra trial ends ${when(p.trialEndsAt) ? `on ${when(p.trialEndsAt)}` : "soon"}. Choose a plan to keep paid features.`;
    case "payment_failed":
      return `A payment for ${s(p.planName, "your plan")} didn't go through. Update your payment method to keep it.`;
    case "workspace_owner_transferred":
      return `${s(p.fromName, "The owner")} made you the owner of ${s(p.workspaceName, "a workspace")}`;
    case "calendar_disconnected":
      return `Syntra lost access to your ${p.provider === "microsoft" ? "Outlook" : "Google"} calendar. Reconnect it to keep events in sync.`;
    default:
      return "Something happened in Syntra";
  }
}

export function notificationUrl(type: string, p: Payload): string | null {
  const meetingId = typeof p.meetingId === "string" ? p.meetingId : null;
  switch (type) {
    case "workspace_invite_accepted":
      return typeof p.workspaceId === "string" ? `/workspaces/${p.workspaceId}/members` : null;
    case "workspace_owner_transferred":
      return typeof p.workspaceId === "string" ? `/workspaces/${p.workspaceId}/settings` : null;
    case "task_assigned":
    case "task_updated":
    case "new_note":
    case "new_decision":
    case "recording_ready":
    case "recording_expiring":
    case "meeting_missed":
    case "meeting_cancelled":
      return meetingId ? `/meetings/${meetingId}` : null;
    case "meeting_reminder":
    case "meeting_invitation":
    case "meeting_updated":
      return typeof p.code === "string" ? `/meeting/${p.code}` : meetingId ? `/meetings/${meetingId}` : null;
    case "new_message":
      return meetingId ? `/meetings/${meetingId}#chat` : null;
    case "invitation_received":
      return "/workspaces";
    case "trial_ending":
    case "payment_failed":
      return typeof p.workspaceId === "string" ? `/workspaces/${p.workspaceId}/settings#billing` : "/settings/billing";
    case "calendar_disconnected":
      return "/settings#calendar";
    default:
      return null;
  }
}

/** Which push preference a notification type falls under. */
export type PushCategory = "meetings" | "chat" | "tasks" | "workspace" | "notes" | "account";
export function pushCategory(type: string): PushCategory {
  if (type === "new_message") return "chat";
  if (type === "task_assigned" || type === "task_updated") return "tasks";
  if (type === "new_note" || type === "new_decision") return "notes";
  if (type === "workspace_invite_accepted" || type === "invitation_received" || type === "workspace_owner_transferred") return "workspace";
  if (type === "trial_ending" || type === "payment_failed" || type === "calendar_disconnected") return "account";
  return "meetings";
}

/** Defaults when the user hasn't chosen: notes are the noisiest, so off. */
export const PUSH_DEFAULTS: Record<PushCategory, boolean> = { meetings: true, chat: true, tasks: true, workspace: true, notes: false, account: true };
