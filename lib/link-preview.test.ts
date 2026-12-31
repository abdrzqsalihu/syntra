import type { LookupAddress } from "node:dns";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { gzipSync } from "node:zlib";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

/** public.test and other.test stand for websites; both are a server on this machine. Everything else goes through the real checks. */
const site = vi.hoisted(() => ({ port: 0, dns: {} as Record<string, string[]>, hits: [] as string[] }));
vi.mock("node:http", async (original) => {
  const real = (await original<{ default: typeof http }>()).default;
  const get = (u: URL, o: http.RequestOptions, cb: (r: http.IncomingMessage) => void) =>
    /^(public|other)\.test$/.test(u.hostname) ? real.get({ ...o, lookup: undefined, host: "127.0.0.1", port: site.port, path: u.pathname + u.search }, cb) : real.get(u, o, cb);
  return { default: { ...real, get } };
});
vi.mock("node:dns", async (original) => {
  const real = await original<typeof import("node:dns")>();
  const lookup = (host: string, _o: unknown, cb: (e: Error | null, a?: LookupAddress[]) => void) =>
    site.dns[host] ? cb(null, site.dns[host].map((address) => ({ address, family: address.includes(":") ? 6 : 4 }))) : cb(new Error("ENOTFOUND"));
  return { ...real, default: { ...real, lookup }, lookup };
});
vi.mock("next/cache", () => ({ unstable_cache: (f: unknown) => f }));

const { imageType, linkPreview, previewImage, readPreview } = await import("./link-preview");
const { checkUrl, isPublicAddress } = await import("./safe-fetch");
const { parsePageMeta } = await import("./page-meta");

const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10, 0, 0]);
const pages: Record<string, (res: http.ServerResponse) => void> = {
  "/good": (r) => r.setHeader("content-type", "text/html; charset=utf-8").end(`<html><head><title>Plain</title><meta property="og:title" content="Tom &amp; Jerry &#8212; <b>x</b>"><meta content='About "it"' name=description><meta property="og:image" content="/pic.png"></head>`),
  "/gzip": (r) => r.setHeader("content-type", "text/html").setHeader("content-encoding", "gzip").end(gzipSync("<title>Zipped</title>")),
  "/bomb": (r) => r.setHeader("content-type", "text/html").setHeader("content-encoding", "gzip").end(gzipSync("<title>Big</title>" + "a".repeat(40_000_000))),
  "/untitled": (r) => r.setHeader("content-type", "text/html").end("<p>nothing"),
  "/pdf": (r) => r.setHeader("content-type", "application/pdf").end("%PDF"),
  "/gone": (r) => r.writeHead(404).end(),
  "/hop": (r) => r.writeHead(302, { location: "http://other.test/good" }).end(),
  "/loop": (r) => r.writeHead(302, { location: "/loop" }).end(),
  "/to-metadata": (r) => r.writeHead(302, { location: "http://169.254.169.254/latest/meta-data" }).end(),
  "/to-file": (r) => r.writeHead(302, { location: "file:///etc/passwd" }).end(),
  "/to-inside": (r) => r.writeHead(302, { location: "http://rebind.test/" }).end(),
  "/badimg": (r) => r.setHeader("content-type", "text/html").end(`<title>T</title><meta property="og:image" content="http://10.0.0.1/x.png">`),
  "/pic.png": (r) => r.setHeader("content-type", "image/png").end(PNG),
  "/fake.png": (r) => r.setHeader("content-type", "image/png").end("<svg onload=alert(1)>"),
};
let server: http.Server;
beforeAll(async () => {
  server = http.createServer((q, r) => {
    site.hits.push(q.url!);
    (pages[q.url!] ?? pages["/gone"])(r);
  });
  await new Promise<void>((ok) => server.listen(0, "127.0.0.1", ok));
  site.port = (server.address() as AddressInfo).port;
  Object.assign(site.dns, { "rebind.test": ["127.0.0.1"], "mixed.test": ["93.184.216.34", "10.0.0.5"], "v6.test": ["::1"] });
});
afterAll(() => new Promise((ok) => server.close(ok)));

const url = (path: string) => `http://public.test${path}`;

describe("reading a page", () => {
  it("gives a title, description, picture and domain, as plain text", async () => {
    expect(await readPreview(url("/good"))).toEqual({ title: "Tom & Jerry — <b>x</b>", description: 'About "it"', domain: "public.test", image: "http://public.test/pic.png" });
    expect((await readPreview(url("/gzip")))?.title).toBe("Zipped");
    expect((await readPreview(url("/hop")))?.domain).toBe("other.test");
    expect((await readPreview(url("/bomb")))?.title).toBe("Big"); // stops reading long before the end
  });

  it("falls back to no preview when there is nothing to show or the page fails", async () => {
    for (const p of ["/untitled", "/pdf", "/gone", "/loop"]) expect(await linkPreview(url(p), readPreview), p).toBeNull();
    expect(await linkPreview("http://nowhere.test/", readPreview)).toBeNull();
  });

  it("asks a site once for the same address, whether it works or not", async () => {
    site.hits.length = 0;
    await Promise.all([1, 2, 3].map(() => linkPreview(url("/good"), readPreview)));
    expect(site.hits).toEqual(["/good"]);
    pages["/down"] = (r) => r.writeHead(500).end();
    await linkPreview(url("/down"), readPreview);
    await linkPreview(url("/down"), readPreview);
    expect(site.hits).toEqual(["/good", "/down"]);
  });
});

describe("addresses that must never be reached", () => {
  it("private, local and reserved ones, however they are written", () => {
    for (const ip of ["127.0.0.1", "10.1.2.3", "172.20.0.1", "192.168.1.1", "169.254.169.254", "100.64.0.1", "0.0.0.0", "224.0.0.1", "255.255.255.255", "::1", "::", "fe80::1", "fd00:ec2::254", "::ffff:127.0.0.1", "64:ff9b::7f00:1", "2002:7f00:1::", "2001:db8::1"]) expect(isPublicAddress(ip), ip).toBe(false);
    for (const ip of ["93.184.216.34", "1.1.1.1", "2606:4700:4700::1111"]) expect(isPublicAddress(ip), ip).toBe(true);
    for (const u of ["http://127.0.0.1/", "http://2130706433/", "http://0x7f.1/", "http://0177.0.0.1/", "http://127.1/", "http://[::1]/", "http://[::ffff:10.0.0.1]/", "http://localhost/", "http://a.com:8080/", "http://a.com:22/", "ftp://a.com/", "https://x@a.com/"]) expect(() => checkUrl(u), u).toThrow();
  });

  it("names that resolve inside, even among public addresses, and redirects that lead there", async () => {
    for (const u of ["http://rebind.test/", "http://mixed.test/", "http://v6.test/", url("/to-metadata"), url("/to-file"), url("/to-inside")]) await expect(readPreview(u), u).rejects.toThrow(/not public|not allowed/);
  });

  it("a page's picture there is dropped, and only real pictures are passed on", async () => {
    expect((await readPreview(url("/badimg")))?.image).toBeNull();
    expect(await previewImage(url("/pic.png"))).toMatchObject({ type: "image/png" });
    expect(await previewImage(url("/fake.png"))).toBeNull();
    expect(await previewImage("http://127.0.0.1/pic.png")).toBeNull();
    expect(imageType(Buffer.from("<svg xmlns="))).toBeNull();
  });
});

describe("hostile markup", () => {
  it("is read in one pass, and scripts and comments aren't", () => {
    expect(parsePageMeta(`<!-- <title>no</title> --><script>"<title>no</title>"</script><title>Yes</title>`).title).toBe("Yes");
    const t = Date.now();
    for (const s of ["<meta ".repeat(130_000), "<title>".repeat(110_000), "<".repeat(768_000), `<meta content="${"a".repeat(760_000)}`, "<script>".repeat(90_000), "<meta a".repeat(100_000) + "=".repeat(60_000)]) parsePageMeta(s);
    expect(Date.now() - t).toBeLessThan(3000);
  });
});
