import { describe, expect, it } from "vitest";

import { deriveMeetingStatus, isMeetingJoinable, meetingStatusLabel, sortMeetingsForDisplay } from "./meeting-status";

describe("deriveMeetingStatus", () => {
  it("an instant meeting with none of the fields set is scheduled, not ended/0", () => {
    expect(deriveMeetingStatus({})).toBe("scheduled");
    expect(deriveMeetingStatus({ cancelledAt: null, startedAt: null, endedAt: null })).toBe("scheduled");
  });

  it("started but not ended is live", () => {
    expect(deriveMeetingStatus({ startedAt: new Date(), endedAt: null, cancelledAt: null })).toBe("live");
  });

  it("ended takes precedence over live (both startedAt and endedAt set)", () => {
    expect(deriveMeetingStatus({ startedAt: new Date(), endedAt: new Date(), cancelledAt: null })).toBe("ended");
  });

  it("cancelled takes precedence over ended and live, even if both are also set", () => {
    const now = new Date();
    expect(deriveMeetingStatus({ cancelledAt: now, startedAt: now, endedAt: now })).toBe("cancelled");
    expect(deriveMeetingStatus({ cancelledAt: now, startedAt: null, endedAt: null })).toBe("cancelled");
  });

  it("every status has a non-empty label", () => {
    for (const status of ["cancelled", "ended", "live", "scheduled"] as const) {
      expect(meetingStatusLabel(status).length).toBeGreaterThan(0);
    }
  });

  it("only scheduled and live meetings are joinable", () => {
    expect(isMeetingJoinable("scheduled")).toBe(true);
    expect(isMeetingJoinable("live")).toBe(true);
    expect(isMeetingJoinable("ended")).toBe(false);
    expect(isMeetingJoinable("cancelled")).toBe(false);
  });
});

describe("sortMeetingsForDisplay", () => {
  const hoursAgo = (h: number) => new Date(Date.now() - h * 60 * 60 * 1000);
  const hoursFromNow = (h: number) => new Date(Date.now() + h * 60 * 60 * 1000);

  it("a just-ended instant meeting (no scheduledAt at all) sorts to the top of the concluded group", () => {
    const olderEnded = { id: "older", createdAt: hoursAgo(5), scheduledAt: hoursAgo(5), startedAt: hoursAgo(5), endedAt: hoursAgo(4), cancelledAt: null };
    const justEndedInstant = { id: "instant", createdAt: hoursAgo(1), scheduledAt: null, startedAt: hoursAgo(1), endedAt: new Date(), cancelledAt: null };
    const stillScheduled = { id: "future", createdAt: hoursAgo(2), scheduledAt: hoursFromNow(2), startedAt: null, endedAt: null, cancelledAt: null };

    const sorted = sortMeetingsForDisplay([olderEnded, stillScheduled, justEndedInstant]);
    const ids = sorted.map((m) => m.id);
    // Upcoming (scheduled) ranks before concluded, and within concluded the
    // instant meeting that ended most recently (now) comes before the one
    // that ended an hour earlier -- it never falls behind scheduledAt=null
    // confusion, and it is NOT simply placed last because it has no scheduledAt.
    expect(ids).toEqual(["future", "instant", "older"]);
  });

  it("upcoming meetings stay chronologically ordered by scheduled start time, soonest first", () => {
    const soon = { id: "soon", createdAt: hoursAgo(1), scheduledAt: hoursFromNow(1), startedAt: null, endedAt: null, cancelledAt: null };
    const later = { id: "later", createdAt: hoursAgo(1), scheduledAt: hoursFromNow(5), startedAt: null, endedAt: null, cancelledAt: null };
    const sorted = sortMeetingsForDisplay([later, soon]);
    expect(sorted.map((m) => m.id)).toEqual(["soon", "later"]);
  });

  it("a live meeting ranks above every upcoming and concluded meeting", () => {
    const live = { id: "live", createdAt: hoursAgo(1), scheduledAt: null, startedAt: new Date(), endedAt: null, cancelledAt: null };
    const soon = { id: "soon", createdAt: hoursAgo(1), scheduledAt: hoursFromNow(1), startedAt: null, endedAt: null, cancelledAt: null };
    const ended = { id: "ended", createdAt: hoursAgo(2), scheduledAt: null, startedAt: hoursAgo(2), endedAt: hoursAgo(1), cancelledAt: null };
    const sorted = sortMeetingsForDisplay([ended, soon, live]);
    expect(sorted.map((m) => m.id)).toEqual(["live", "soon", "ended"]);
  });
});
