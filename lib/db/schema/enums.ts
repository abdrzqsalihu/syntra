import { pgEnum } from "drizzle-orm/pg-core";

// Workspace role, per the authorization matrix in the Technical Specification.
export const workspaceRoleEnum = pgEnum("workspace_role", ["owner", "admin", "member"]);

export const workspacePlanEnum = pgEnum("workspace_plan", ["free", "pro", "team", "business"]);

export const invitationStatusEnum = pgEnum("invitation_status", [
  "pending",
  "accepted",
  "expired",
  "revoked",
]);

export const meetingParticipantRoleEnum = pgEnum("meeting_participant_role", [
  "host",
  "participant",
]);

export const recordingStatusEnum = pgEnum("recording_status", [
  "processing",
  "ready",
  "failed",
]);

// Distinguishes which external system a webhook event id came from, so Stream's
// and Clerk's event ids can never collide in processed_webhook_events.
export const webhookSourceEnum = pgEnum("webhook_source", ["stream", "clerk", "paddle", "bachs"]);

export const noteTypeEnum = pgEnum("note_type", ["note", "decision"]);
export const noteStatusEnum = pgEnum("note_status", ["draft", "published"]);
export const taskStatusEnum = pgEnum("task_status", ["open", "done"]);
export const notificationTypeEnum = pgEnum("notification_type", [
  "workspace_invite_accepted",
  "task_assigned",
  "new_note",
  "new_decision",
  "meeting_reminder",
  "meeting_missed",
  "recording_ready",
  "invitation_received",
  "new_message",
  "meeting_invitation",
  "meeting_updated",
  "meeting_cancelled",
  "task_updated",
  "trial_ending",
  "payment_failed",
  "recording_expiring",
  "calendar_disconnected",
  "workspace_owner_transferred",
]);

export const emailDeliveryStatusEnum = pgEnum("email_delivery_status", ["pending", "sent", "failed"]);
