import { beforeEach, describe, expect, it, vi } from "vitest";

const s = vi.hoisted(() => ({ allowed: true, body: "" as string | null, linkPreview: vi.fn() }));
vi.mock("@/lib/chat-access", () => ({ resolveActor: async () => ({ streamId: "me" }), canUseChat: async () => s.allowed }));
vi.mock("@/lib/db", () => ({ db: { select: () => ({ from: () => ({ where: async () => (s.body === null ? [] : [{ body: s.body }]) }) }) } }));
vi.mock("@/lib/rate-limit", () => ({ rateLimit: async () => true }));
vi.mock("@/lib/link-preview", () => ({ linkPreview: s.linkPreview, previewImage: async () => null }));

const { GET } = await import("./route");
const id = "11111111-1111-4111-8111-111111111111";
const get = (query: string) => GET(new Request(`http://syntra.test/meeting/m/preview?${query}`), { params: Promise.resolve({ id: "m" }) });

beforeEach(() => {
  s.allowed = true;
  s.body = "see https://example.com/a and javascript:alert(1)";
  s.linkPreview.mockReset().mockResolvedValue({ domain: "example.com", title: "Example", description: null, image: null });
});

describe("the link preview route", () => {
  it("previews a link in a message the person can read", async () => {
    const { preview } = await (await get(`message=${id}&n=0`)).json();
    expect(preview).toMatchObject({ url: "https://example.com/a", title: "Example", image: false });
  });

  it("fetches nothing for someone who isn't in the chat, such as a person in the waiting room", async () => {
    s.allowed = false;
    expect((await get(`message=${id}&n=0`)).status).toBe(404);
    expect(s.linkPreview).not.toHaveBeenCalled();
  });

  it("only fetches links from the stored message, never an address in the request", async () => {
    expect((await get(`message=${id}&n=1&url=http://169.254.169.254/`)).status).toBe(404);
    expect((await get("message=http://169.254.169.254/&n=0")).status).toBe(400);
    s.body = null;
    expect((await get(`message=${id}&n=0`)).status).toBe(404);
    expect(s.linkPreview).not.toHaveBeenCalled();
  });

  it("answers normally when a page has no preview", async () => {
    s.linkPreview.mockResolvedValue(null);
    const res = await get(`message=${id}&n=0`);
    expect([res.status, await res.json()]).toEqual([200, { preview: null }]);
  });
});
