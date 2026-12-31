import { and, eq } from "drizzle-orm";

import { canUseChat, resolveActor } from "@/lib/chat-access";
import { db } from "@/lib/db";
import { messages } from "@/lib/db/schema";
import { linkPreview, previewImage } from "@/lib/link-preview";
import { previewUrls, type LinkPreview } from "@/lib/links";
import { rateLimit } from "@/lib/rate-limit";

export const maxDuration = 20;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const none = (status = 200) => Response.json({ preview: null }, { status, headers: { "cache-control": "no-store" } });

/**
 * GET /meeting/<call id>/preview?message=<id>&n=<which link>[&image=1]
 *
 * The caller names a message, never an address: only links in a chat they can
 * read are ever fetched, so this can't be used to reach other addresses. It
 * lives under /meeting because a guest's cookie is only sent there, and is a
 * route rather than a server action because those run one at a time: a slow
 * website must not hold up sending a message or letting someone in.
 */
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id: meetingId } = await params;
  const q = new URL(req.url).searchParams;
  const messageId = q.get("message") ?? "";
  const n = Number(q.get("n") ?? 0);
  if (!UUID.test(messageId) || !Number.isInteger(n)) return none(400);

  const actor = await resolveActor(meetingId).catch(() => null);
  if (!actor || !(await canUseChat(meetingId, actor))) return none(404);
  const [m] = await db.select({ body: messages.body }).from(messages).where(and(eq(messages.id, messageId), eq(messages.meetingId, meetingId)));
  const url = m && previewUrls(m.body)[n];
  if (!url) return none(404);
  if (!(await rateLimit(`link-preview:${actor.streamId}`, 240, 5 * 60 * 1000))) return none(429);

  const p = await linkPreview(url);
  if (q.get("image")) {
    const img = p?.image ? await previewImage(p.image) : null;
    if (!img) return new Response(null, { status: 404 });
    return new Response(new Uint8Array(img.body), {
      headers: {
        "content-type": img.type,
        "cache-control": "private, max-age=86400",
        "x-content-type-options": "nosniff",
        "content-security-policy": "default-src 'none'; sandbox",
      },
    });
  }
  if (!p) return none();
  const preview: LinkPreview = { url, domain: p.domain, title: p.title, description: p.description, image: !!p.image };
  return Response.json({ preview }, { headers: { "cache-control": "private, max-age=3600" } });
}
