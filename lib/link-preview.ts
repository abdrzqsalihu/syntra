import "server-only";
import { unstable_cache } from "next/cache";

import { checkUrl, fetchPublic } from "@/lib/safe-fetch";
import { decodeHtml, parsePageMeta } from "@/lib/page-meta";

/**
 * Link previews, made by Syntra's own server: no third-party service. A page
 * is read once a day at most, however many people and messages share it
 * (Next's shared cache); one that fails isn't asked again for a few minutes.
 */
export type StoredPreview = { title: string; description: string | null; domain: string; image: string | null };

export const domainOf = (url: string) => new URL(url).hostname.replace(/^www\./, "");

// YouTube only names its videos after 800 KB of script.
/** Null when the page answered but has nothing to show; throws when it couldn't be read. */
export async function readPreview(url: string): Promise<StoredPreview | null> {
  const page = await fetchPublic(url, { accept: "text/html,application/xhtml+xml", types: /^(text\/html|application\/xhtml\+xml)/, maxBytes: 1536 * 1024, cut: true });
  const meta = parsePageMeta(decodeHtml(page.body, page.type));
  if (!meta.title) return null;
  let image: string | null = null;
  try {
    if (meta.image) image = checkUrl(new URL(meta.image, page.url).href).href;
  } catch {
    /* an image address that isn't allowed: the preview goes without */
  }
  return { title: meta.title, description: meta.description, domain: domainOf(page.url), image };
}

const cached = unstable_cache(readPreview, ["link-preview-v1"], { revalidate: 24 * 60 * 60 });

const RETRY_MS = 5 * 60 * 1000;
const failed = new Map<string, number>();
const running = new Map<string, Promise<StoredPreview | null>>();

/** The preview for an address, or null. Never throws; `load` is replaced in tests. */
export async function linkPreview(url: string, load: (url: string) => Promise<StoredPreview | null> = cached): Promise<StoredPreview | null> {
  const until = failed.get(url);
  if (until && until > Date.now()) return null;
  let p = running.get(url);
  if (!p) {
    p = load(url)
      .catch(() => {
        if (failed.size > 500) failed.clear();
        failed.set(url, Date.now() + RETRY_MS);
        return null;
      })
      .finally(() => running.delete(url));
    running.set(url, p);
  }
  return p;
}

const IMAGE_MAX = 3 * 1024 * 1024;

/** What the bytes really are, whatever the server calls them. SVG is left out: it can carry scripts. */
export function imageType(b: Uint8Array): string | null {
  const ascii = (from: number, to: number) => String.fromCharCode(...b.subarray(from, to));
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "image/jpeg";
  if (b[0] === 0x89 && ascii(1, 4) === "PNG") return "image/png";
  if (ascii(0, 4) === "GIF8") return "image/gif";
  if (ascii(0, 4) === "RIFF" && ascii(8, 12) === "WEBP") return "image/webp";
  if (ascii(4, 8) === "ftyp" && /^(avif|avis)/.test(ascii(8, 12))) return "image/avif";
  return null;
}

/** A preview's picture, passed through Syntra so a link can't collect the addresses of everyone in the meeting. */
export async function previewImage(url: string): Promise<{ type: string; body: Buffer } | null> {
  try {
    const r = await fetchPublic(url, { accept: "image/avif,image/webp,image/png,image/jpeg,image/gif", types: /^(image\/|application\/octet-stream)/, maxBytes: IMAGE_MAX });
    const type = imageType(r.body);
    return type ? { type, body: r.body } : null;
  } catch {
    return null;
  }
}
