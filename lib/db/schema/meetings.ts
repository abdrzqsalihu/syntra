import { relations, sql } from "drizzle-orm";
import {
  boolean,
  check,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

import { meetingParticipantRoleEnum, recordingStatusEnum } from "./enums";
import { users } from "./users";
import { workspaces } from "./workspaces";

/**
 * A read-optimized mirror of a Stream call for history, search and continuity.
 * NEVER the source of truth for live access -- lib/meetingAccess.ts and Stream
 * remain that. workspaceId is null for a personal/instant meeting.
 */
export const meetings = pgTable(
  "meetings",
  {
    id: text("id").primaryKey(), // Stream call id -- never a second identifier
    workspaceId: text("workspace_id").references(() => workspaces.id),
    title: text("title").notNull(),
    // The one reliable timestamp every meeting has, scheduled or not --
    // scheduledAt is null for an instant meeting, so "when was this created"
    // has no other source. Never use epoch/0 as a fallback for a missing
    // date; this column exists so nothing ever needs to.
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    scheduledAt: timestamp("scheduled_at", { withTimezone: true }),
    startedAt: timestamp("started_at", { withTimezone: true }),
    endedAt: timestamp("ended_at", { withTimezone: true }),
    createdBy: text("created_by")
      .notNull()
      .references(() => users.id),
    isPersonalRoom: boolean("is_personal_room").notNull().default(false),
    cancelledAt: timestamp("cancelled_at", { withTimezone: true }),
    // Which `scheduledAt` value a reminder/missed-meeting notification was
    // already sent for -- not a boolean, so a reschedule (a changed
    // scheduledAt) automatically makes the job eligible again, with no
    // separate reset step needed anywhere a reschedule might happen.
    reminderSentForScheduledAt: timestamp("reminder_sent_for_scheduled_at", { withTimezone: true }),
    missedNotifiedForScheduledAt: timestamp("missed_notified_for_scheduled_at", { withTimezone: true }),
    // Short public meeting code ("abc-defg-hij") used in links instead of the
    // Stream call id. Nullable so meetings created before codes existed get one
    // lazily the first time a link is built (lib/meeting-code.ts).
    code: text("code"),
    // Who can read this meeting's notes and decisions -- independent of
    // workspace roles and of meeting-admin rights:
    //   everyone  anyone with access to the meeting (default, the old behaviour)
    //   selected  the host plus the Stream user ids in notesAccess
    //   host      the creator only
    notesVisibility: text("notes_visibility").$type<"everyone" | "selected" | "host">().notNull().default("everyone"),
    // Stream user ids (Clerk ids for members, guest ids for guests) allowed when notesVisibility = "selected".
    notesAccess: jsonb("notes_access").$type<string[]>().notNull().default([]),
    // Planned length, for calendar events and invitations.
    durationMinutes: integer("duration_minutes").notNull().default(30),
    // iCalendar SEQUENCE: bumped on every reschedule/cancel so calendar apps
    // replace the earlier invitation instead of adding a second event.
    calendarSequence: integer("calendar_sequence").notNull().default(0),
  },
  (t) => [
    index("meetings_workspace_id_idx").on(t.workspaceId),
    uniqueIndex("meetings_code_idx").on(t.code),
    index("meetings_created_by_idx").on(t.createdBy),
    index("meetings_scheduled_at_idx").on(t.scheduledAt),
  ]
);

/**
 * Historical record of who attended a meeting, independent of *current*
 * workspace membership. Written only from Stream webhooks, never polled.
 * Exactly one of userId (a Clerk account) or guestId (an account-free guest)
 * is set; joinedAt is the first join, leftAt the latest leave.
 */
export const meetingParticipants = pgTable(
  "meeting_participants",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    meetingId: text("meeting_id")
      .notNull()
      .references(() => meetings.id),
    userId: text("user_id").references(() => users.id),
    guestId: uuid("guest_id").references(() => guests.id),
    role: meetingParticipantRoleEnum("role").notNull(),
    joinedAt: timestamp("joined_at", { withTimezone: true }).notNull().defaultNow(),
    leftAt: timestamp("left_at", { withTimezone: true }),
  },
  (t) => [
    index("meeting_participants_meeting_id_idx").on(t.meetingId),
    index("meeting_participants_user_id_idx").on(t.userId),
    // One attendance row per person per meeting: a rejoin reopens the row
    // (leftAt back to null) instead of stacking a duplicate.
    uniqueIndex("meeting_participants_meeting_user_idx").on(t.meetingId, t.userId).where(sql`${t.userId} IS NOT NULL`),
    uniqueIndex("meeting_participants_meeting_guest_idx").on(t.meetingId, t.guestId).where(sql`${t.guestId} IS NOT NULL`),
    // Exactly one of userId / guestId is set -- never both, never neither.
    check(
      "meeting_participants_exactly_one_identity",
      sql`(${t.userId} IS NOT NULL) != (${t.guestId} IS NOT NULL)`
    ),
  ]
);

/**
 * A non-account visitor, scoped to the one meeting their access token was
 * issued for. claimedByUserId is set only on explicit confirmation after the
 * guest signs up -- never auto-matched by name.
 */
export const guests = pgTable(
  "guests",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    name: text("name").notNull(),
    claimedByUserId: text("claimed_by_user_id").references(() => users.id),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("guests_claimed_by_user_id_idx").on(t.claimedByUserId)]
);

/**
 * Metadata mirror of a Stream-hosted recording. A meeting can have more than
 * one if recording was stopped and restarted. Written by webhook, never polled.
 */
export const recordings = pgTable(
  "recordings",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    meetingId: text("meeting_id")
      .notNull()
      .references(() => meetings.id),
    streamRecordingId: text("stream_recording_id").notNull(),
    url: text("url"),
    durationS: integer("duration_s"),
    status: recordingStatusEnum("status").notNull().default("processing"),
    readyAt: timestamp("ready_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    // Set when the file was removed (retention, account or workspace deletion).
    // The row stays so history shows a recording existed.
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
  },
  (t) => [
    index("recordings_meeting_id_idx").on(t.meetingId),
    uniqueIndex("recordings_stream_recording_id_idx").on(t.streamRecordingId),
  ]
);

export const meetingsRelations = relations(meetings, ({ one, many }) => ({
  workspace: one(workspaces, { fields: [meetings.workspaceId], references: [workspaces.id] }),
  participants: many(meetingParticipants),
  recordings: many(recordings),
}));

export type Meeting = typeof meetings.$inferSelect;
export type NewMeeting = typeof meetings.$inferInsert;
export type MeetingParticipant = typeof meetingParticipants.$inferSelect;
export type NewMeetingParticipant = typeof meetingParticipants.$inferInsert;
export type Guest = typeof guests.$inferSelect;
export type NewGuest = typeof guests.$inferInsert;
export type Recording = typeof recordings.$inferSelect;
export type NewRecording = typeof recordings.$inferInsert;
