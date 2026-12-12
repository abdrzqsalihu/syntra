import { describe, expect, it } from "vitest";

import { deriveMeetingStatus, isMeetingJoinable, meetingStatusLabel } from "./meeting-status";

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
