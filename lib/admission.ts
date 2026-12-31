/**
 * Where someone stands with one meeting's door, read from their Stream call
 * membership (role + custom), which only Syntra's server writes:
 *
 *   waiting   asked to join, the host hasn't answered
 *   declined  asked and was turned down, never admitted
 *   blocked   was in the meeting and was removed; can't ask again
 *   restored  the host lets them ask again; still outside until they ask and are let in
 *   admitted  may join
 *
 * Stream replaces `custom` as a whole on every write, so each write carries
 * the history (removed / declined) along with the new status.
 */
export type AdmissionState = "waiting" | "declined" | "blocked" | "restored" | "admitted";

type Member = { role?: string; custom?: Record<string, unknown> };

export function admissionState(m: Member): AdmissionState {
  if (m.role !== "pending") return "admitted";
  if (m.custom?.status === "denied") return m.custom.removed ? "blocked" : "declined";
  if (m.custom?.status === "restored") return "restored";
  return "waiting";
}

/** What happened to them in this meeting before, for the host to see when they ask again. */
export function historyOf(m: Member): "removed" | "declined" | null {
  return m.custom?.removed ? "removed" : m.custom?.declined ? "declined" : null;
}

/** The part of `custom` that outlives a change of status. */
export function keepHistory(m: Member | undefined): Record<string, unknown> {
  const { removed, removedAt, declined } = m?.custom ?? {};
  return { ...(removed ? { removed: true } : {}), ...(removedAt ? { removedAt } : {}), ...(declined ? { declined: true } : {}) };
}

export type AdmissionPerson = {
  id: string;
  name: string;
  image?: string;
  kind: "guest" | "account" | "workspace";
  state: AdmissionState;
  previously: "removed" | "declined" | null;
  /** When they asked (waiting) or were turned away, in ms; null for records from before this was kept. */
  at: number | null;
  /** When someone removed last opened the link again, unless the host chose to keep them out. */
  triedAt: number | null;
};

export type Admissions = { waiting: AdmissionPerson[]; turnedAway: AdmissionPerson[] };

export type AdmissionAnswer = { ok: true; note?: string } | { ok: false; message: string };

/* ——— telling the host once ——— */

export type Knock = { key: string; id: string; kind: "waiting" | "tried"; person: AdmissionPerson };

/** Everything at the door that needs an answer: requests first, oldest first, then removed people who came back. */
export function knocksOf(a: Admissions): Knock[] {
  return [
    ...a.waiting.map((p) => ({ key: `${p.id}:${p.previously ? "again" : "ask"}:${p.at ?? 0}`, id: p.id, kind: "waiting" as const, person: p })),
    ...a.turnedAway.filter((p) => p.state === "blocked" && p.triedAt).map((p) => ({ key: `${p.id}:tried:${p.triedAt}`, id: p.id, kind: "tried" as const, person: p })),
  ];
}

export type Alerted = { key: string; id: string; at: number };
const QUIET_MS = 60_000;
const kindOf = (key: string) => /:(ask|again|tried):/.exec(key)?.[1];

/**
 * Which knocks deserve a sound and a notification now. Each request alerts
 * once, however often the list is re-read, the call reconnects or the page
 * reloads; and someone cancelling and asking over and over alerts at most
 * once a minute. A removed person asking again counts separately, so their
 * first new request is never kept quiet by the one before the removal.
 */
export function newAlerts(knocks: Knock[], alerted: Alerted[], now: number): { fresh: Knock[]; alerted: Alerted[] } {
  const unseen = knocks.filter((k) => !alerted.some((a) => a.key === k.key));
  if (!unseen.length) return { fresh: [], alerted };
  const fresh = unseen.filter((k) => !alerted.some((a) => a.id === k.id && kindOf(a.key) === kindOf(k.key) && now - a.at < QUIET_MS));
  return {
    fresh,
    alerted: [...alerted, ...unseen.map((k) => ({ key: k.key, id: k.id, at: fresh.includes(k) ? now : 0 }))].slice(-200),
  };
}
