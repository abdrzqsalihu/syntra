"use client";

import { useEffect, useRef, useState } from "react";

import { previewUrls, splitLinks, type LinkPreview } from "@/lib/links";
import { cn } from "@/lib/utils";

/** A message's text exactly as written, with web addresses clickable. */
export function MessageText({ body }: { body: string }) {
  return (
    <>
      {splitLinks(body).map((p, i) =>
        p.href ? (
          <a
            key={i}
            href={p.href}
            title={p.href}
            target="_blank"
            rel="noopener noreferrer nofollow ugc"
            className="break-all underline decoration-content/40 underline-offset-2 transition-colors hover:decoration-content focus-visible:rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/60"
          >
            {p.text}
          </a>
        ) : (
          p.text
        )
      )}
    </>
  );
}

// One request per address for as long as the page is open, however many messages repeat it.
type Found = { preview: LinkPreview; image: string | null } | null;
const asked = new Map<string, Promise<Found>>();

function ask(meetingId: string, messageId: string, n: number, url: string): Promise<Found> {
  const key = `${meetingId} ${url}`;
  let p = asked.get(key);
  if (!p) {
    const at = `/meeting/${encodeURIComponent(meetingId)}/preview?message=${messageId}&n=${n}`;
    p = fetch(at)
      .then(async (r) => {
        if (!r.ok) throw new Error(String(r.status));
        const { preview } = (await r.json()) as { preview: LinkPreview | null };
        return preview && { preview, image: preview.image ? `${at}&image=1` : null };
      })
      .catch(() => {
        asked.delete(key); // offline or refused, not "nothing to show": the next message with it may ask again
        return null;
      });
    asked.set(key, p);
  }
  return p;
}

function Card({ found, onSize }: { found: NonNullable<Found>; onSize?: () => void }) {
  const [image, setImage] = useState(found.image);
  const { preview } = found;
  return (
    <a
      href={preview.url}
      target="_blank"
      rel="noopener noreferrer nofollow ugc"
      className="flex max-w-full overflow-hidden rounded-xl bg-sunken text-left ring-1 ring-inset ring-hairline transition-colors hover:ring-hairline-strong focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/60"
    >
      <span className="min-w-0 flex-1 px-3 py-2.5">
        <span className="block truncate text-[11.5px] text-content-3">{preview.domain}</span>
        <span className="mt-0.5 line-clamp-2 break-words text-[13px] font-semibold leading-snug text-content">{preview.title}</span>
        {preview.description && <span className="mt-0.5 line-clamp-2 break-words text-[12px] leading-snug text-content-2">{preview.description}</span>}
      </span>
      {image && (
        // Passed through Syntra's own route: next/image can't optimise it without a session.
        // eslint-disable-next-line @next/next/no-img-element
        <img src={image} alt="" loading="lazy" decoding="async" onLoad={onSize} onError={() => setImage(null)} className="w-[88px] shrink-0 self-stretch object-cover" />
      )}
    </a>
  );
}

/**
 * Previews for the links in a message, once it is near the screen. Nothing is
 * shown while they load or when there are none: the link in the text is
 * always there.
 */
export function LinkPreviews({ meetingId, messageId, body, className, onSize }: { meetingId: string; messageId: string; body: string; className?: string; onSize?: () => void }) {
  const box = useRef<HTMLDivElement>(null);
  const [found, setFound] = useState<Record<string, Found>>({});
  const urls = previewUrls(body);
  const key = urls.join(" ");

  useEffect(() => {
    if (!key || !box.current) return;
    let gone = false;
    const io = new IntersectionObserver(
      ([e]) => {
        if (!e.isIntersecting) return;
        io.disconnect();
        key.split(" ").forEach((url, n) => ask(meetingId, messageId, n, url).then((f) => !gone && f && setFound((all) => ({ ...all, [url]: f }))));
      },
      { rootMargin: "300px" }
    );
    io.observe(box.current);
    return () => {
      gone = true;
      io.disconnect();
    };
  }, [key, meetingId, messageId]);

  const count = Object.keys(found).length;
  useEffect(() => {
    if (count) onSize?.();
  }, [count, onSize]);

  if (!urls.length) return null;
  return (
    <div ref={box} className={cn("flex min-h-px flex-col gap-1.5", count > 0 && "mt-1.5", className)}>
      {urls.map((u) => found[u] && <Card key={u} found={found[u]!} onSize={onSize} />)}
    </div>
  );
}
