/**
 * Shared date and time typesetting. Times are always 24-hour "14:05" in the
 * mono face (they hang in margins and line up as a column); dates are words.
 * All functions format in the viewer's local time zone.
 */

export function toDate(d: Date | string | number): Date {
  return d instanceof Date ? d : new Date(d);
}

export function clock(d: Date | string): string {
  const x = toDate(d);
  return `${String(x.getHours()).padStart(2, "0")}:${String(x.getMinutes()).padStart(2, "0")}`;
}

export function startOfDay(d: Date | string): Date {
  const x = new Date(toDate(d));
  x.setHours(0, 0, 0, 0);
  return x;
}

export function dayDiff(a: Date | string, b: Date | string = new Date()): number {
  return Math.round((startOfDay(a).getTime() - startOfDay(b).getTime()) / 86_400_000);
}

export function isSameDay(a: Date | string, b: Date | string): boolean {
  return dayDiff(a, b) === 0;
}

/** "Today", "Tomorrow", "Yesterday", weekday within the week, else "Mon 12 Jan" (+ year if not this year). */
export function dayWord(d: Date | string, now: Date = new Date()): string {
  const diff = dayDiff(d, now);
  if (diff === 0) return "Today";
  if (diff === 1) return "Tomorrow";
  if (diff === -1) return "Yesterday";
  const x = toDate(d);
  if (diff > 1 && diff < 7) return x.toLocaleDateString(undefined, { weekday: "long" });
  return longDate(x, now);
}

/** "Tuesday 15 December" (+ year if not this year). */
export function longDate(d: Date | string, now: Date = new Date()): string {
  const x = toDate(d);
  return x.toLocaleDateString(undefined, {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: x.getFullYear() === now.getFullYear() ? undefined : "numeric",
  });
}

/** "15 Dec" (+ year if not this year). */
export function shortDate(d: Date | string, now: Date = new Date()): string {
  const x = toDate(d);
  return x.toLocaleDateString(undefined, {
    day: "numeric",
    month: "short",
    year: x.getFullYear() === now.getFullYear() ? undefined : "numeric",
  });
}

/** Mono dateline for running heads: "15.12.2026". */
export function dateline(d: Date | string): string {
  const x = toDate(d);
  return `${String(x.getDate()).padStart(2, "0")}.${String(x.getMonth() + 1).padStart(2, "0")}.${x.getFullYear()}`;
}

/** Duration between two instants as "1h 05m" / "42m" / "<1m" / "0m". */
export function span(from: Date | string, to: Date | string): string {
  const ms = Math.max(0, toDate(to).getTime() - toDate(from).getTime());
  return durationWords(Math.round(ms / 1000));
}

export function durationWords(totalSeconds: number): string {
  const m = Math.floor(totalSeconds / 60);
  if (totalSeconds <= 0) return "0m";
  if (m < 1) return "<1m";
  const h = Math.floor(m / 60);
  return h > 0 ? `${h}h ${String(m % 60).padStart(2, "0")}m` : `${m}m`;
}

/** Timecode for players and the room: "04:12" or "1:04:12". */
export function timecode(totalSeconds: number): string {
  const s = Math.max(0, Math.floor(totalSeconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  const mm = String(m).padStart(2, "0");
  const ss = String(sec).padStart(2, "0");
  return h > 0 ? `${h}:${mm}:${ss}` : `${mm}:${ss}`;
}

/** Countdown parts until a moment, for the Home "next up" clock. */
export function until(target: Date | string, now: Date = new Date()) {
  const ms = toDate(target).getTime() - now.getTime();
  const past = ms < 0;
  const s = Math.floor(Math.abs(ms) / 1000);
  return {
    past,
    days: Math.floor(s / 86400),
    hours: Math.floor((s % 86400) / 3600),
    minutes: Math.floor((s % 3600) / 60),
    seconds: s % 60,
  };
}

/** "in 12 min", "in 3 h", "2 days ago" -- short relative phrase. */
export function relative(d: Date | string, now: Date = new Date()): string {
  const ms = toDate(d).getTime() - now.getTime();
  const abs = Math.abs(ms);
  const min = Math.round(abs / 60_000);
  const phrase =
    min < 1 ? "now" : min < 60 ? `${min} min` : min < 60 * 24 ? `${Math.round(min / 60)} h` : `${Math.round(min / 1440)} d`;
  if (phrase === "now") return "now";
  return ms > 0 ? `in ${phrase}` : `${phrase} ago`;
}

/** Local YYYY-MM-DD and HH:MM for native date/time inputs. */
export function toDateInput(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}
export function toTimeInput(d: Date): string {
  return clock(d);
}
export function fromInputs(date: string, time: string): Date | null {
  if (!date || !time) return null;
  const [y, mo, da] = date.split("-").map(Number);
  const [h, mi] = time.split(":").map(Number);
  const x = new Date(y, mo - 1, da, h, mi, 0, 0);
  return Number.isNaN(x.getTime()) ? null : x;
}

/** Extracts a meeting id from a pasted link or a bare id. */
export function parseMeetingLink(raw: string): string | null {
  const v = raw.trim();
  const match = v.match(/\/meeting\/([^/?#\s]+)/);
  if (match) return match[1];
  return /^[\w-]+$/.test(v) ? v : null;
}

export function meetingUrl(id: string): string {
  const origin = (process.env.NEXT_PUBLIC_BASE_URL || (typeof window !== "undefined" ? window.location.origin : "")).replace(/\/+$/, "");
  return `${origin}/meeting/${id}`;
}
