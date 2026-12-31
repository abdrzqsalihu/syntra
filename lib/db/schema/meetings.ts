import { relations, sql } from "drizzle-orm";
import {
  boolean,
  check,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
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
    // The clock behind the maximum call length (lib/meeting-limits.ts). A run
    // starts with the first session and carries on through short gaps, so
    // leaving and rejoining never restarts it. startedAt/endedAt above are
    // history; these three are the live state.
    sessionId: text("session_id"),
    sessionStartedAt: timestamp("session_started_at", { withTimezone: true }),
    sessionEndedAt: timestamp("session_ended_at", { withTimezone: true }),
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
 * One recording take: from pressing Record to it stopping. A restart is a new
 * row, never an update of the previous one. egressId is Stream's id for the
 * take (every recording webhook carries it); the files Stream produced for it
 * are in recording_files. streamRecordingId is only set on rows made before
 * takes had an identity of their own (it held Stream's call session id).
 */
export const recordings = pgTable(
  "recordings",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    meetingId: text("meeting_id")
      .notNull()
      .references(() => meetings.id),
    streamRecordingId: text("stream_recording_id"),
    egressId: text("egress_id"),
    url: text("url"),
    // Every file of the take added together.
    durationS: integer("duration_s"),
    status: recordingStatusEnum("status").notNull().default("processing"),
    startedAt: timestamp("started_at", { withTimezone: true }),
    endedAt: timestamp("ended_at", { withTimezone: true }),
    readyAt: timestamp("ready_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    // Set when the files were removed (retention, account or workspace deletion).
    // The row stays so history shows a recording existed.
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
    // The last failed attempt at deleting the files, so one stubborn recording can't hold up the rest.
    deleteAttemptedAt: timestamp("delete_attempted_at", { withTimezone: true }),
  },
  (t) => [
    index("recordings_meeting_id_idx").on(t.meetingId),
    uniqueIndex("recordings_stream_recording_id_idx").on(t.streamRecordingId),
    uniqueIndex("recordings_egress_id_idx").on(t.egressId),
  ]
);

/** The files Stream made for a take: one, or several when it ran past two hours. */
export const recordingFiles = pgTable(
  "recording_files",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    recordingId: uuid("recording_id")
      .notNull()
      .references(() => recordings.id, { onDelete: "cascade" }),
    meetingId: text("meeting_id").notNull(),
    sessionId: text("session_id").notNull(),
    filename: text("filename").notNull(),
    startedAt: timestamp("started_at", { withTimezone: true }),
    endedAt: timestamp("ended_at", { withTimezone: true }),
    durationS: integer("duration_s"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
  },
  (t) => [
    index("recording_files_recording_id_idx").on(t.recordingId),
    // The identity Stream itself uses for a file; a repeated webhook lands on the same row.
    uniqueIndex("recording_files_stream_file_idx").on(t.meetingId, t.sessionId, t.filename),
  ]
);

export type RecordingUsageStatus = "reserved" | "active" | "stopped" | "settled" | "released";

/**
 * The recording allowance ledger: one row per take, with the same id. It has
 * no foreign keys on purpose, so deleting a meeting, workspace or account
 * never gives recorded time back.
 *   reserved  start requested, Stream hasn't confirmed    counts reservedSeconds
 *   active    recording                                   counts reservedSeconds
 *   stopped   over, files still processing                counts usedSeconds (clock time)
 *   settled   final                                       counts usedSeconds (length of the files)
 *   released  never produced a recording                  counts nothing
 */
export const recordingUsage = pgTable(
  "recording_usage",
  {
    id: uuid("id").primaryKey(),
    // Whose allowance: a Team workspace, or a person (their personal meetings and the workspaces on their plan).
    ownerType: text("owner_type").$type<"user" | "workspace">().notNull(),
    ownerId: text("owner_id").notNull(),
    meetingId: text("meeting_id").notNull(),
    status: text("status").$type<RecordingUsageStatus>().notNull().default("reserved"),
    reservedSeconds: integer("reserved_seconds").notNull().default(0),
    usedSeconds: integer("used_seconds").notNull().default(0),
    // Decides which month the take counts in.
    requestedAt: timestamp("requested_at", { withTimezone: true }).notNull().defaultNow(),
    startedAt: timestamp("started_at", { withTimezone: true }),
    // When the reservation runs out and the recording has to stop.
    authorisedUntil: timestamp("authorised_until", { withTimezone: true }),
    stoppedAt: timestamp("stopped_at", { withTimezone: true }),
    stopReason: text("stop_reason"),
    checkedAt: timestamp("checked_at", { withTimezone: true }),
  },
  (t) => [
    index("recording_usage_owner_idx").on(t.ownerType, t.ownerId, t.requestedAt),
    index("recording_usage_unsettled_idx").on(t.status).where(sql`${t.status} IN ('reserved', 'active', 'stopped')`),
    // One recording at a time in a meeting, whatever races to start it.
    uniqueIndex("recording_usage_one_open_idx").on(t.meetingId).where(sql`${t.status} IN ('reserved', 'active')`),
  ]
);

/**
 * Who is in a call right now, or about to be (heldUntil, taken when someone
 * presses Join). Counted under a lock, so two people can't take the last place.
 */
export const meetingSeats = pgTable(
  "meeting_seats",
  {
    meetingId: text("meeting_id")
      .notNull()
      .references(() => meetings.id, { onDelete: "cascade" }),
    // Stream user id: a Clerk id, or a guest's id.
    userId: text("user_id").notNull(),
    // Their connections (two devices are one person).
    sessions: jsonb("sessions").$type<string[]>().notNull().default([]),
    heldUntil: timestamp("held_until", { withTimezone: true }),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.meetingId, t.userId] })]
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
export type RecordingFile = typeof recordingFiles.$inferSelect;
export type RecordingUsage = typeof recordingUsage.$inferSelect;
