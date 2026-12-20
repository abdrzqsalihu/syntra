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

export type MeetingTimestamps = {
  scheduledAt?: Date | null;
  startedAt?: Date | null;
  endedAt?: Date | null;
  cancelledAt?: Date | null;
  createdAt: Date;
};

/**
 * "When did this meeting last actually do something" -- not scheduledAt
 * alone, which is null for every instant meeting and would otherwise sort
 * them arbitrarily. Ended/cancelled meetings sort by when that happened
 * (so one that just ended jumps to the top of a recency-ordered list
 * immediately); a meeting that hasn't reached either state yet falls back
 * to scheduledAt, then createdAt for an instant meeting with neither.
 */
export function meetingActivityTimestamp(meeting: MeetingTimestamps): Date {
  return meeting.endedAt ?? meeting.cancelledAt ?? meeting.startedAt ?? meeting.scheduledAt ?? meeting.createdAt;
}

/**
 * Orders meetings the way a "recent meetings" list should read: whatever is
 * live right now first, then meetings still to come in the order they'll
 * actually happen (soonest first), then everything that's already
 * concluded (ended or cancelled) with the most recently concluded first --
 * never sorted by scheduledAt alone, so a just-ended instant meeting (no
 * scheduledAt at all) still lands exactly where it belongs.
 */
export function sortMeetingsForDisplay<T extends MeetingTimestamps>(meetings: T[]): T[] {
  const rank = (status: MeetingStatus) => (status === "live" ? 0 : status === "scheduled" ? 1 : 2); // ended/cancelled last
  return [...meetings].sort((a, b) => {
    const sa = deriveMeetingStatus(a);
    const sb = deriveMeetingStatus(b);
    const ra = rank(sa);
    const rb = rank(sb);
    if (ra !== rb) return ra - rb;
    if (ra === 1) {
      // Upcoming: soonest first.
      return (a.scheduledAt ?? a.createdAt).getTime() - (b.scheduledAt ?? b.createdAt).getTime();
    }
    // Live, or concluded: most recently active first.
    return meetingActivityTimestamp(b).getTime() - meetingActivityTimestamp(a).getTime();
  });
}
