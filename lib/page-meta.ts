/**
 * Title, description and image from a web page's <head>. The page is
 * untrusted: it is scanned once from start to end (no regular expression runs
 * over the whole document), and everything returned is plain text.
 */
export type PageMeta = { title: string | null; description: string | null; image: string | null };

const NAMED: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", ndash: "–", mdash: "—", hellip: "…", rsquo: "’", lsquo: "‘", ldquo: "“", rdquo: "”", middot: "·", bull: "•", copy: "©", reg: "®", trade: "™" };

export function decodeEntities(s: string): string {
  return s.replace(/&(?:#(\d{1,7})|#x([0-9a-f]{1,6})|([a-z]{2,8}));/gi, (all, dec, hex, name) => {
    if (name) return NAMED[name.toLowerCase()] ?? all;
    const code = dec ? Number(dec) : parseInt(hex, 16);
    return code > 0 && code <= 0x10ffff && !(code >= 0xd800 && code <= 0xdfff) ? String.fromCodePoint(code) : "";
  });
}

/** One line of plain text, without control or direction-changing characters, no longer than `max`. */
function clean(s: string | undefined | null, max: number): string | null {
  if (!s) return null;
  const t = decodeEntities(s.slice(0, max * 8))
    .replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!t) return null;
  return t.length > max ? `${t.slice(0, max - 1).trimEnd()}…` : t;
}

const space = (c: string) => c === " " || c === "\n" || c === "\t" || c === "\r" || c === "\f";

/** Reads a tag's attributes from `i` (just after its name). Returns them and where the tag ends. */
function attributes(html: string, i: number): { attrs: Record<string, string>; end: number } {
  const attrs: Record<string, string> = {};
  const n = html.length;
  while (i < n && html[i] !== ">") {
    if (space(html[i]) || html[i] === "/") {
      i++;
      continue;
    }
    const from = i;
    while (i < n && !space(html[i]) && html[i] !== "=" && html[i] !== ">" && html[i] !== "/") i++;
    const name = html.slice(from, Math.min(i, from + 40)).toLowerCase();
    while (i < n && space(html[i])) i++;
    if (html[i] !== "=") {
      if (i === from) i++;
      continue;
    }
    i++;
    while (i < n && space(html[i])) i++;
    const q = html[i];
    let value: string;
    if (q === '"' || q === "'") {
      const close = html.indexOf(q, i + 1);
      const end = close < 0 ? n : close;
      value = html.slice(i + 1, end);
      i = end + 1;
    } else {
      const start = i;
      while (i < n && !space(html[i]) && html[i] !== ">") i++;
      value = html.slice(start, i);
    }
    if (!(name in attrs)) attrs[name] = value;
  }
  return { attrs, end: i + 1 };
}

export function parsePageMeta(html: string): PageMeta {
  const meta = new Map<string, string>();
  let title: string | undefined;
  const lower = html.toLowerCase();
  let i = 0;
  while ((i = lower.indexOf("<", i)) >= 0) {
    if (lower.startsWith("<!--", i)) {
      const end = lower.indexOf("-->", i + 4);
      if (end < 0) break;
      i = end + 3;
    } else if (lower.startsWith("<meta", i)) {
      const { attrs, end } = attributes(html, i + 5);
      const key = (attrs.property || attrs.name || "").trim().toLowerCase();
      if (key && attrs.content && !meta.has(key)) meta.set(key, attrs.content);
      i = end;
    } else if (title === undefined && /^<title[\s>]/.test(lower.slice(i, i + 7))) {
      const from = lower.indexOf(">", i);
      const to = from < 0 ? -1 : lower.indexOf("</title", from);
      if (to < 0) break;
      title = html.slice(from + 1, to);
      i = to + 7;
    } else if (/^<(script|style|noscript|svg|template)[\s>]/.test(lower.slice(i, i + 10))) {
      const name = /^<([a-z]+)/.exec(lower.slice(i, i + 10))![1];
      const end = lower.indexOf(`</${name}`, i);
      if (end < 0) break;
      i = end + name.length + 2;
    } else if (lower.startsWith("<body", i) && meta.size) break;
    else i++;
  }
  const first = (...keys: string[]) => keys.map((k) => meta.get(k)).find((v) => v && v.trim());
  return {
    title: clean(first("og:title", "twitter:title") ?? title, 160),
    description: clean(first("og:description", "twitter:description", "description"), 240),
    image: decodeEntities((first("og:image:secure_url", "og:image", "og:image:url", "twitter:image", "twitter:image:src") ?? "").slice(0, 4096)).trim() || null,
  };
}

/** Bytes to text, using the charset the server or the page names. */
export function decodeHtml(body: Uint8Array, contentType: string): string {
  const head = new TextDecoder("latin1").decode(body.subarray(0, 2048));
  const charset = /charset\s*=\s*["']?([\w-]{2,40})/i.exec(contentType)?.[1] ?? /<meta[^>]{0,200}charset\s*=\s*["']?([\w-]{2,40})/i.exec(head)?.[1] ?? "utf-8";
  try {
    return new TextDecoder(charset).decode(body);
  } catch {
    return new TextDecoder().decode(body);
  }
}
