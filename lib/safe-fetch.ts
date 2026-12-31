import "server-only";
import { lookup as dnsLookup, type LookupAddress } from "node:dns";
import http from "node:http";
import https from "node:https";
import { BlockList, isIP, type LookupFunction } from "node:net";
import { createBrotliDecompress, createGunzip, createInflate } from "node:zlib";

import { safeUrl } from "@/lib/links";

/**
 * Fetches an address someone typed into a chat, without letting it reach
 * anything but the public internet: http(s) on the standard ports only, every
 * address the name resolves to is checked and the checked one is the one
 * connected to (so DNS can't change in between), each redirect goes through
 * the same checks, and time and size are capped. No cookies or credentials
 * are sent.
 */

const blocked = new BlockList();
for (const [net, bits] of [
  ["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8], ["169.254.0.0", 16], ["172.16.0.0", 12],
  ["192.0.0.0", 24], ["192.0.2.0", 24], ["192.88.99.0", 24], ["192.168.0.0", 16], ["198.18.0.0", 15],
  ["198.51.100.0", 24], ["203.0.113.0", 24], ["224.0.0.0", 4], ["240.0.0.0", 4],
] as const) blocked.addSubnet(net, bits, "ipv4");
// Inside 2000::/3, the ranges that are reserved or carry an IPv4 address in them.
for (const [net, bits] of [["2001::", 23], ["2001:db8::", 32], ["2002::", 16], ["3fff::", 20]] as const) blocked.addSubnet(net, bits, "ipv6");
const globalV6 = new BlockList();
globalV6.addSubnet("2000::", 3, "ipv6");

export function isPublicAddress(ip: string): boolean {
  const v = isIP(ip);
  if (v === 4) return !blocked.check(ip, "ipv4");
  if (v === 6) return globalV6.check(ip, "ipv6") && !blocked.check(ip, "ipv6");
  return false;
}

export class BlockedUrlError extends Error {}

/** Resolves a name and refuses it if any of its addresses isn't public. */
const publicLookup: LookupFunction = (hostname, options, callback) => {
  dnsLookup(hostname, { ...options, all: true }, (err, found) => {
    const list = (found ?? []) as LookupAddress[];
    if (err) return callback(err, "", 0);
    if (!list.length || list.some((a) => !isPublicAddress(a.address))) return callback(new BlockedUrlError("address is not public"), "", 0);
    if (options.all) return callback(null, list as never);
    callback(null, list[0].address, list[0].family);
  });
};

export function checkUrl(raw: string): URL {
  const href = safeUrl(raw);
  if (!href) throw new BlockedUrlError("address not allowed");
  const u = new URL(href);
  if (u.port) throw new BlockedUrlError("port not allowed");
  const host = u.hostname.replace(/^\[|\]$/g, "");
  // Node connects to a literal address without asking the lookup, so it is checked here.
  if (isIP(host) && !isPublicAddress(host)) throw new BlockedUrlError("address is not public");
  return u;
}

export type Fetched = { url: string; type: string; body: Buffer; truncated: boolean };
type Options = { accept: string; types: RegExp; maxBytes: number; timeoutMs?: number; /** Keep the first maxBytes instead of failing. */ cut?: boolean };

const REDIRECTS = 4;

function once(u: URL, o: Options, signal: AbortSignal): Promise<Fetched | { redirect: string }> {
  return new Promise((resolve, reject) => {
    const req = (u.protocol === "https:" ? https : http).get(
      u,
      {
        lookup: publicLookup,
        agent: false,
        signal,
        maxHeaderSize: 32 * 1024,
        headers: { accept: o.accept, "accept-encoding": "gzip, deflate, br", "accept-language": "en", "user-agent": "Mozilla/5.0 (compatible; LinkPreview/1.0)" },
      },
      (res) => {
        const status = res.statusCode ?? 0;
        const done = (e: Error) => {
          req.destroy();
          reject(e);
        };
        if (status >= 300 && status < 400 && res.headers.location) {
          req.destroy();
          return resolve({ redirect: res.headers.location });
        }
        const type = (res.headers["content-type"] ?? "").toLowerCase();
        if (status !== 200) return done(new Error(`status ${status}`));
        if (!o.types.test(type)) return done(new Error("unexpected content type"));

        const encoding = res.headers["content-encoding"];
        const unzip = encoding === "gzip" ? createGunzip() : encoding === "br" ? createBrotliDecompress() : encoding === "deflate" ? createInflate() : null;
        const stream = unzip ? res.pipe(unzip) : res;
        const chunks: Buffer[] = [];
        let size = 0; // counted after decompression, so a small file that unpacks to gigabytes stops here too
        const finish = (truncated: boolean) => {
          req.destroy();
          unzip?.destroy();
          resolve({ url: u.href, type, body: Buffer.concat(chunks).subarray(0, o.maxBytes), truncated });
        };
        stream.on("data", (c: Buffer) => {
          chunks.push(c);
          size += c.length;
          if (size <= o.maxBytes) return;
          if (o.cut) finish(true);
          else {
            unzip?.destroy();
            done(new Error("too large"));
          }
        });
        stream.on("end", () => finish(false));
        stream.on("error", reject);
        res.on("error", reject);
        res.on("aborted", () => reject(new Error("connection closed")));
      }
    );
    req.on("error", reject);
  });
}

export async function fetchPublic(raw: string, o: Options): Promise<Fetched> {
  const signal = AbortSignal.timeout(o.timeoutMs ?? 6000); // for the whole journey, redirects included
  let u = checkUrl(raw);
  for (let hop = 0; hop <= REDIRECTS; hop++) {
    const r = await once(u, o, signal);
    if (!("redirect" in r)) return r;
    let next: string;
    try {
      next = new URL(r.redirect, u).href;
    } catch {
      throw new BlockedUrlError("bad redirect");
    }
    u = checkUrl(next);
  }
  throw new Error("too many redirects");
}
