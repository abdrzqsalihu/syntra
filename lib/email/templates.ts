/**
 * Plain template functions, not a template-engine dependency -- Resend just
 * wants a subject/html/text triple. Kept visually consistent with Syntra's
 * Violet & Periwinkle identity (Ink/Slate surface, single Electric Violet accent) but with safe,
 * inline-styled, table-free markup that renders correctly in Gmail/Outlook.
 */

const ACCENT = "#6619F4";
const BG = "#17141F";
const SURFACE = "#1D1927";
const TEXT = "#F7F5FB";
// Electric Violet (#6619F4) is dark enough that white text on it passes AA, unlike the brighter #CB3CFF before it.
const ON_ACCENT = "#FFFFFF";
const MUTED = "rgba(247,245,251,0.66)";

function shell(opts: { preheader: string; heading: string; bodyHtml: string; ctaLabel?: string; ctaUrl?: string }): string {
  const { preheader, heading, bodyHtml, ctaLabel, ctaUrl } = opts;
  return `<!doctype html>
<html>
  <body style="margin:0;padding:0;background:${BG};font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Helvetica,Arial,sans-serif;">
    <span style="display:none;max-height:0;overflow:hidden;">${preheader}</span>
    <div style="max-width:480px;margin:0 auto;padding:40px 20px;">
      <div style="background:${SURFACE};border:1px solid rgba(255,255,255,0.1);border-radius:16px;padding:40px 32px;">
        <p style="margin:0 0 24px;font-size:13px;font-weight:700;letter-spacing:0.05em;text-transform:uppercase;color:${ACCENT};">Syntra</p>
        <h1 style="margin:0 0 16px;font-size:22px;font-weight:600;color:${TEXT};">${heading}</h1>
        <div style="font-size:15px;line-height:1.6;color:${MUTED};">${bodyHtml}</div>
        ${
          ctaLabel && ctaUrl
            ? `<a href="${ctaUrl}" style="display:inline-block;margin-top:28px;padding:12px 24px;background:${ACCENT};color:${ON_ACCENT};text-decoration:none;font-weight:700;font-size:14px;border-radius:999px;">${ctaLabel}</a>`
            : ""
        }
      </div>
      <p style="margin:24px 0 0;font-size:12px;color:rgba(255,255,255,0.35);text-align:center;">You're receiving this because of activity in a Syntra workspace you belong to.</p>
    </div>
  </body>
</html>`;
}

function formatWhen(iso: string): string {
  return new Date(iso).toLocaleString("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

export type MeetingEmailPayload = {
  meetingTitle: string;
  scheduledAt: string;
  workspaceName: string | null;
  meetingUrl: string;
};

export function meetingReminderEmail(p: MeetingEmailPayload) {
  const when = formatWhen(p.scheduledAt);
  const subject = `Starting soon: ${p.meetingTitle}`;
  return {
    subject,
    html: shell({
      preheader: `${p.meetingTitle} starts at ${when}`,
      heading: "Your meeting starts soon",
      bodyHtml: `<p style="margin:0 0 8px;"><strong style="color:${TEXT};">${p.meetingTitle}</strong></p><p style="margin:0;">${when}${p.workspaceName ? ` &middot; ${p.workspaceName}` : ""}</p>`,
      ctaLabel: "Join meeting",
      ctaUrl: p.meetingUrl,
    }),
    text: `${p.meetingTitle} starts at ${when}${p.workspaceName ? ` (${p.workspaceName})` : ""}. Join: ${p.meetingUrl}`,
  };
}

export function meetingMissedEmail(p: MeetingEmailPayload) {
  const when = formatWhen(p.scheduledAt);
  const subject = `You missed: ${p.meetingTitle}`;
  return {
    subject,
    html: shell({
      preheader: `${p.meetingTitle} was scheduled for ${when}`,
      heading: "You missed a scheduled meeting",
      bodyHtml: `<p style="margin:0 0 8px;"><strong style="color:${TEXT};">${p.meetingTitle}</strong></p><p style="margin:0;">Was scheduled for ${when}${p.workspaceName ? ` &middot; ${p.workspaceName}` : ""}</p>`,
      ctaLabel: "View meeting",
      ctaUrl: p.meetingUrl,
    }),
    text: `${p.meetingTitle} was scheduled for ${when}${p.workspaceName ? ` (${p.workspaceName})` : ""} and doesn't look like it happened. View: ${p.meetingUrl}`,
  };
}

export type RecordingEmailPayload = {
  meetingTitle: string;
  workspaceName: string | null;
  meetingUrl: string;
};

export function recordingReadyEmail(p: RecordingEmailPayload) {
  const subject = `Recording ready: ${p.meetingTitle}`;
  return {
    subject,
    html: shell({
      preheader: `The recording for ${p.meetingTitle} is ready to watch`,
      heading: "Your recording is ready",
      bodyHtml: `<p style="margin:0 0 8px;"><strong style="color:${TEXT};">${p.meetingTitle}</strong></p><p style="margin:0;">${p.workspaceName ?? "Personal meeting"}</p>`,
      ctaLabel: "Watch recording",
      ctaUrl: p.meetingUrl,
    }),
    text: `The recording for ${p.meetingTitle} is ready. Watch: ${p.meetingUrl}`,
  };
}
