/**
 * The one place meeting status is derived -- the meetings list and the
 * meeting detail page both import this, so "what does this meeting's state
 * actually mean" can never drift between the two. Precedence is
 * deliberate and matches the meeting lifecycle, not just whichever field
 * happens to be checked first: cancelled beats ended (a cancelled meeting
 * is never "ended", even if its old scheduledAt has since passed), ended
 * beats live (call.ended from Stream is authoritative over a stale
 * started-but-not-left state), live beats scheduled.
 */
export type MeetingStatus = "cancelled" | "ended" | "live" | "scheduled";

export function deriveMeetingStatus(meeting: {
  cancelledAt?: Date | null;
  endedAt?: Date | null;
  startedAt?: Date | null;
}): MeetingStatus {
  if (meeting.cancelledAt) return "cancelled";
  if (meeting.endedAt) return "ended";
  if (meeting.startedAt) return "live";
  return "scheduled";
}

export function meetingStatusLabel(status: MeetingStatus): string {
  switch (status) {
    case "cancelled":
      return "Cancelled";
    case "ended":
      return "Ended";
    case "live":
      return "In progress";
    case "scheduled":
      return "Scheduled";
  }
}

/** Can this meeting still be joined? Only while scheduled or already live -- never once it's ended or cancelled. */
export function isMeetingJoinable(status: MeetingStatus): boolean {
  return status === "scheduled" || status === "live";
}
