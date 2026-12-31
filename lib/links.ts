/**
 * Finds web addresses in plain message text. Only http and https are ever
 * linked; the text itself is left exactly as written.
 */
export type TextPart = { text: string; href?: undefined } | { text: string; href: string };

// Quotes, angle brackets, whitespace, control and direction-changing characters end an address.
const CANDIDATE = /(?:https?:\/\/|www\.)[^\s<>"`\u0000-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2060-\u2069]+/gi;
const PAIRS: Record<string, string> = { ")": "(", "]": "[", "}": "{" };

/** Punctuation that belongs to the sentence, not the address: "(see https://a.com/b)." */
function trimEnd(s: string): string {
  for (;;) {
    const last = s[s.length - 1];
    if (!last) return s;
    if (/[.,;:!?'*_~…’”]/.test(last)) s = s.slice(0, -1);
    else if (PAIRS[last] && s.split(last).length > s.split(PAIRS[last]).length) s = s.slice(0, -1);
    else return s;
  }
}

/** The address as a safe absolute URL, or null: other protocols, credentials ("https://bank.com@evil.com") and malformed hosts are refused. */
export function safeUrl(raw: string): string | null {
  let u: URL;
  try {
    u = new URL(/^www\./i.test(raw) ? `https://${raw}` : raw);
  } catch {
    return null;
  }
  if (u.protocol !== "https:" && u.protocol !== "http:") return null;
  if (u.username || u.password) return null;
  if (!/^[^.]+(\.[^.]+)+\.?$/.test(u.hostname) || u.href.length > 2048) return null;
  return u.href;
}

export function splitLinks(body: string): TextPart[] {
  const parts: TextPart[] = [];
  let at = 0;
  for (const m of body.matchAll(CANDIDATE)) {
    // Mid-word matches ("xhttps://…", "me@www.a.com") aren't addresses.
    if (m.index > 0 && /[\p{L}\p{N}@_./]/u.test(body[m.index - 1])) continue;
    const text = trimEnd(m[0]);
    const href = safeUrl(text);
    if (!href) continue;
    if (m.index > at) parts.push({ text: body.slice(at, m.index) });
    parts.push({ text, href });
    at = m.index + text.length;
  }
  if (at < body.length) parts.push({ text: body.slice(at) });
  return parts;
}

export const PREVIEWS_PER_MESSAGE = 3;

/** The distinct addresses in a message that get a preview. */
export function previewUrls(body: string): string[] {
  const urls = splitLinks(body).flatMap((p) => (p.href ? [p.href.split("#")[0]] : []));
  return [...new Set(urls)].slice(0, PREVIEWS_PER_MESSAGE);
}

export type LinkPreview = { url: string; domain: string; title: string; description: string | null; image: boolean };
