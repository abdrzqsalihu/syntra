// Generates Syntra's favicon, app icons and social-sharing images into /public.
//
//   node scripts/brand/generate.mjs
//
// Renders each asset with a headless Chromium (Edge or Chrome) over the
// DevTools protocol -- no image libraries needed -- so the social cards use
// the real Manrope/JetBrains Mono type and the site's own cloud shader.
// Set BROWSER_PATH to point at Chrome/Edge if it isn't found.

import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

import { tileSvg } from "./mark.mjs";
import { scenes } from "./scenes.mjs";

const PUBLIC = resolve(import.meta.dirname, "../../public");
const CANDIDATES = [
  process.env.BROWSER_PATH,
  "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
  "C:/Program Files/Google/Chrome/Application/chrome.exe",
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  "/usr/bin/google-chrome",
  "/usr/bin/chromium",
].filter(Boolean);
const BROWSER = CANDIDATES.find((p) => existsSync(p));
if (!BROWSER) throw new Error("No Chrome/Edge found -- set BROWSER_PATH.");

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const work = mkdtempSync(join(tmpdir(), "syntra-brand-"));

/* ——— a tiny DevTools client ——— */
const port = 9400 + Math.floor(Math.random() * 400);
const proc = spawn(BROWSER, ["--headless=new", "--hide-scrollbars", "--force-device-scale-factor=1", `--remote-debugging-port=${port}`, `--user-data-dir=${join(work, "profile")}`, "about:blank"], { stdio: "ignore" });
let target;
for (let i = 0; i < 60 && !target; i++) {
  try {
    target = (await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()).find((t) => t.type === "page");
  } catch {}
  if (!target) await sleep(250);
}
const ws = new WebSocket(target.webSocketDebuggerUrl);
await new Promise((r) => (ws.onopen = r));
let seq = 0;
const waiting = new Map();
ws.onmessage = (m) => {
  const d = JSON.parse(m.data);
  if (d.id && waiting.has(d.id)) (waiting.get(d.id)(d.result), waiting.delete(d.id));
};
const send = (method, params = {}) => new Promise((r) => (waiting.set(++seq, r), ws.send(JSON.stringify({ id: seq, method, params }))));
const evaluate = async (expression) => (await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true })).result?.value;
await send("Page.enable");

/** Render an HTML document at w x h and return PNG bytes (transparent where the page is). */
async function render(html, w, h, { transparent = false } = {}) {
  const file = join(work, `a${++seq}.html`);
  writeFileSync(file, html);
  await send("Emulation.setDeviceMetricsOverride", { width: w, height: h, deviceScaleFactor: 1, mobile: false });
  await send("Emulation.setDefaultBackgroundColorOverride", transparent ? { color: { r: 0, g: 0, b: 0, a: 0 } } : {});
  await send("Page.navigate", { url: pathToFileURL(file).href });
  for (let i = 0; i < 80; i++) {
    const ready = await evaluate(`document.readyState === "complete" && (!document.getElementById("clouds") || window.__clouds === true)`);
    if (ready) break;
    await sleep(150);
  }
  await evaluate(`document.fonts ? document.fonts.ready.then(() => true) : true`);
  await sleep(300);
  const shot = await send("Page.captureScreenshot", { format: "png", clip: { x: 0, y: 0, width: w, height: h, scale: 1 }, captureBeyondViewport: false });
  return Buffer.from(shot.data, "base64");
}

const iconPage = (svg, size) =>
  `<!doctype html><html><head><style>html,body{margin:0;background:transparent}svg{display:block;width:${size}px;height:${size}px}</style></head><body>${svg}</body></html>`;

/** Pack PNG images into one .ico (PNG-in-ICO, read by every current browser). */
function ico(images) {
  const head = Buffer.alloc(6 + 16 * images.length);
  head.writeUInt16LE(0, 0);
  head.writeUInt16LE(1, 2);
  head.writeUInt16LE(images.length, 4);
  let offset = head.length;
  images.forEach(({ size, png }, i) => {
    const e = 6 + 16 * i;
    head.writeUInt8(size >= 256 ? 0 : size, e);
    head.writeUInt8(size >= 256 ? 0 : size, e + 1);
    head.writeUInt8(0, e + 2);
    head.writeUInt8(0, e + 3);
    head.writeUInt16LE(1, e + 4);
    head.writeUInt16LE(32, e + 6);
    head.writeUInt32LE(png.length, e + 8);
    head.writeUInt32LE(offset, e + 12);
    offset += png.length;
  });
  return Buffer.concat([head, ...images.map((i) => i.png)]);
}

const out = (name, data) => {
  writeFileSync(join(PUBLIC, name), data);
  console.log("  public/" + name);
};

console.log("Icons");
// The scalable favicon: the bold cut, because browsers draw it at 16-32px.
out("icon.svg", tileSvg({ size: 32, weight: "bold", scale: 0.7 }));
// favicon.ico for everything that still asks for it: bold at 16 and 32, regular from 48.
const icoImages = [];
for (const size of [16, 32, 48]) {
  const svg = tileSvg({ size, weight: size < 48 ? "bold" : "regular", scale: size < 48 ? 0.7 : 0.64 });
  icoImages.push({ size, png: await render(iconPage(svg, size), size, size, { transparent: true }) });
}
out("favicon.ico", ico(icoImages));
out("favicon-32x32.png", icoImages[1].png);
// iOS home screen: full bleed (iOS applies its own rounding), mark sized for the squircle.
out("apple-touch-icon.png", await render(iconPage(tileSvg({ size: 180, shape: "square", scale: 0.56 }), 180), 180, 180));
// Android / PWA: the rounded tile, plus a maskable full-bleed version with the mark in the safe zone.
out("icon-192x192.png", await render(iconPage(tileSvg({ size: 192, scale: 0.62 }), 192), 192, 192, { transparent: true }));
out("icon-512x512.png", await render(iconPage(tileSvg({ size: 512, scale: 0.62 }), 512), 512, 512, { transparent: true }));
out("icon-maskable-512x512.png", await render(iconPage(tileSvg({ size: 512, shape: "square", scale: 0.46 }), 512), 512, 512));

console.log("Social");
for (const s of scenes) out(s.file, await render(s.html, s.w, s.h));

ws.close();
proc.kill();
