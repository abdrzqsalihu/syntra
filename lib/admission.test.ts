import { describe, expect, it } from "vitest";

import { admissionState, historyOf, keepHistory, knocksOf, newAlerts, type AdmissionPerson, type Alerted } from "./admission";
import { deviceIssue, deviceProblem } from "./device-problem";

const person = (over: Partial<AdmissionPerson> = {}): AdmissionPerson => ({ id: "g1", name: "Ada", kind: "guest", state: "waiting", previously: null, at: 1000, triedAt: null, ...over });

describe("where someone stands", () => {
  it("tells removed, turned down, allowed to ask, waiting and admitted apart", () => {
    const p = (custom?: Record<string, unknown>, role = "pending") => admissionState({ role, custom });
    expect(p({ status: "denied", removed: true })).toBe("blocked");
    expect(p({ status: "denied" })).toBe("declined");
    expect(p({ status: "restored", removed: true })).toBe("restored");
    expect(p({ status: "pending", removed: true })).toBe("waiting");
    expect(p({ removed: true }, "participant")).toBe("admitted");
    expect(historyOf({ custom: { removed: true, declined: true } })).toBe("removed");
    expect(keepHistory({ custom: { status: "denied", removed: true, removedAt: 5, triedAt: 9, quiet: true } })).toEqual({ removed: true, removedAt: 5 });
  });
});

describe("telling the host about a request", () => {
  const list = (...waiting: AdmissionPerson[]) => knocksOf({ waiting, turnedAway: [] });

  it("happens once, whatever is re-read, and the request stays listed", () => {
    let seen: Alerted[] = [];
    const first = newAlerts(list(person()), seen, 10_000);
    expect(first.fresh).toHaveLength(1);
    seen = JSON.parse(JSON.stringify(first.alerted)); // a reload reads it back from storage
    for (const later of [11_000, 500_000, 9_000_000]) expect(newAlerts(list(person()), seen, later).fresh).toEqual([]);
    expect(list(person())).toHaveLength(1);
  });

  it("a second person is announced; the first isn't again", () => {
    const { alerted } = newAlerts(list(person()), [], 0);
    expect(newAlerts(list(person(), person({ id: "g2", at: 2000 })), alerted, 1).fresh.map((k) => k.id)).toEqual(["g2"]);
  });

  it("asking again later is announced; asking over and over within a minute isn't", () => {
    const { alerted } = newAlerts(list(person()), [], 100_000);
    const spam = newAlerts(list(person({ at: 2000 })), alerted, 110_000);
    expect(spam.fresh).toEqual([]);
    expect(newAlerts(list(person({ at: 3000 })), spam.alerted, 170_000).fresh).toHaveLength(1);
  });

  it("someone removed who comes back is announced, then again when they really ask", () => {
    const back = knocksOf({ waiting: [], turnedAway: [person({ state: "blocked", previously: "removed", triedAt: 7 })] });
    expect(back).toMatchObject([{ kind: "tried" }]);
    const { fresh, alerted } = newAlerts(back, [], 100_000);
    expect(fresh).toHaveLength(1);
    expect(newAlerts(list(person({ previously: "removed", at: 8 })), alerted, 100_500).fresh).toMatchObject([{ kind: "waiting", person: { previously: "removed" } }]);
    const asked = newAlerts(list(person()), [], 90_000).alerted; // let in, removed and asking again, all within a minute
    expect(newAlerts(list(person({ previously: "removed", at: 8 })), asked, 100_500).fresh).toHaveLength(1);
    expect(knocksOf({ waiting: [], turnedAway: [person({ state: "blocked", triedAt: null }), person({ state: "restored", triedAt: 7 })] })).toEqual([]);
  });
});

describe("cameras and microphones that don't work", () => {
  const err = (name: string, message = "") => Object.assign(new Error(message), { name });
  it("gets a plain explanation for each cause", () => {
    expect(deviceIssue(err("NotAllowedError"), true)).toBe("blocked");
    expect(deviceIssue(undefined, false)).toBe("blocked");
    expect(deviceIssue(err("NotFoundError", "Requested device not found"), true)).toBe("missing");
    expect(deviceIssue(err("NotReadableError"), true)).toBe("busy");
    expect(deviceIssue(err("Error", "odd"), true)).toBe("failed");
    expect(deviceIssue(undefined, true)).toBeNull();
    expect(deviceProblem(null, null)).toBeNull();
    expect(deviceProblem("missing", null)?.title).toBe("No camera found.");
    expect(deviceProblem("missing", "missing")?.title).toBe("No camera or microphone found.");
    expect(deviceProblem(null, "busy")?.title).toBe("Microphone busy.");
  });
});
