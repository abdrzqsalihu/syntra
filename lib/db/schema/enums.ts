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
export const webhookSourceEnum = pgEnum("webhook_source", ["stream", "clerk"]);
