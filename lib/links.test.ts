import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { MessageText } from "@/components/chat/MessageText";
import { previewUrls, safeUrl, splitLinks } from "./links";

const hrefs = (s: string) => splitLinks(s).flatMap((p) => p.href ?? []);
const html = (body: string) => renderToStaticMarkup(createElement(MessageText, { body }));

describe("links in a message", () => {
  it("finds one at the start, middle and end, and leaves the text exactly as written", () => {
    for (const s of ["https://a.com/x is it", "see https://a.com/x now", "it's https://a.com/x", "line one\n  https://a.com/x\n\nline two", "no link here"]) {
      expect(splitLinks(s).map((p) => p.text).join("")).toBe(s);
      expect(hrefs(s)).toEqual(s.includes("https") ? ["https://a.com/x"] : []);
    }
  });

  it("finds several, and www addresses", () => {
    expect(hrefs("https://a.com, http://b.org/q?x=1&y=2#z and www.c.net!")).toEqual(["https://a.com/", "http://b.org/q?x=1&y=2#z", "https://www.c.net/"]);
  });

  it("leaves the sentence's punctuation out and the address's own in", () => {
    expect(hrefs("(see https://a.com/b).")).toEqual(["https://a.com/b"]);
    expect(hrefs("https://en.wikipedia.org/wiki/Bass_(fish)")).toEqual(["https://en.wikipedia.org/wiki/Bass_(fish)"]);
    expect(hrefs('"https://a.com/b"?')).toEqual(["https://a.com/b"]);
  });

  it("refuses other protocols, hidden destinations and malformed addresses", () => {
    for (const s of ["javascript:alert(1)", "data:text/html,<script>1</script>", "file:///etc/passwd", "vbscript:x", "https://", "https://nodot", "https://google.com@evil.com/login", "https://user:pw@a.com", "http://a..com", "me@www.a.com"]) {
      expect(hrefs(s), s).toEqual([]);
    }
    expect(safeUrl("javascript:alert(1)")).toBeNull();
    // Direction-changing characters can't dress up an address.
    expect(hrefs("https://a.com/\u202Egpj.exe")).toEqual(["https://a.com/"]);
  });

  it("is shown as a link that opens safely in a new tab, with everything else escaped", () => {
    const out = html('hi <img src=x onerror=alert(1)> https://a.com/?q="><script>');
    expect(out).toContain('href="https://a.com/?q="');
    expect(out).toContain('target="_blank"');
    expect(out).toContain('rel="noopener noreferrer nofollow ugc"');
    expect(out).not.toMatch(/<img|<script/);
    expect(html("javascript:alert(1)")).toBe("javascript:alert(1)");
  });

  it("previews each address once, and only the first few", () => {
    expect(previewUrls("https://a.com https://a.com/#x https://b.com https://c.com https://d.com")).toEqual(["https://a.com/", "https://b.com/", "https://c.com/"]);
  });

  it("copes with a long hostile message quickly", () => {
    const t = Date.now();
    splitLinks("https://a.com/" + ")".repeat(1980));
    splitLinks("www.".repeat(500));
    expect(Date.now() - t).toBeLessThan(500);
  });
});
