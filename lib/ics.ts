/**
 * iCalendar (RFC 5545) for meeting invitations sent by Syntra itself (when
 * the organiser has no calendar connected). The UID is stable per meeting
 * and SEQUENCE increases with every change, so calendars update or cancel
 * the same event instead of adding duplicates.
 */
export type IcsEvent = {
  meetingId: string;
  sequence: number;
  title: string;
  description?: string;
  url: string;
  start: Date;
  durationMinutes: number;
  organizer: { name: string; email: string };
  attendees: { email: string; name?: string | null }[];
  method: "REQUEST" | "CANCEL";
};

function stamp(d: Date): string {
  return d.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
}

function text(v: string): string {
  return v.replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");
}

function param(v: string): string {
  return `"${v.replace(/"/g, "'")}"`;
}

/** Lines longer than 75 octets are folded (CRLF + space). */
function fold(line: string): string {
  const out: string[] = [];
  let rest = line;
  while (Buffer.byteLength(rest, "utf8") > 75) {
    let cut = 75;
    while (Buffer.byteLength(rest.slice(0, cut), "utf8") > 75) cut--;
    out.push(rest.slice(0, cut));
    rest = " " + rest.slice(cut);
  }
  out.push(rest);
  return out.join("\r\n");
}

export function icsUid(meetingId: string): string {
  return `${meetingId}@syntra`;
}

export function buildIcs(e: IcsEvent, now = new Date()): string {
  const end = new Date(e.start.getTime() + e.durationMinutes * 60_000);
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Syntra//Meetings//EN",
    "CALSCALE:GREGORIAN",
    `METHOD:${e.method}`,
    "BEGIN:VEVENT",
    `UID:${icsUid(e.meetingId)}`,
    `SEQUENCE:${e.sequence}`,
    `DTSTAMP:${stamp(now)}`,
    `DTSTART:${stamp(e.start)}`,
    `DTEND:${stamp(end)}`,
    `SUMMARY:${text(e.title)}`,
    `DESCRIPTION:${text([e.description, `Join: ${e.url}`].filter(Boolean).join("\n\n"))}`,
    `LOCATION:${text(e.url)}`,
    `URL:${e.url}`,
    `ORGANIZER;CN=${param(e.organizer.name)}:mailto:${e.organizer.email}`,
    ...e.attendees.map(
      (a) => `ATTENDEE;${a.name ? `CN=${param(a.name)};` : ""}ROLE=REQ-PARTICIPANT;PARTSTAT=NEEDS-ACTION;RSVP=TRUE:mailto:${a.email}`
    ),
    `STATUS:${e.method === "CANCEL" ? "CANCELLED" : "CONFIRMED"}`,
    "TRANSP:OPAQUE",
    "END:VEVENT",
    "END:VCALENDAR",
  ];
  return lines.map(fold).join("\r\n") + "\r\n";
}
