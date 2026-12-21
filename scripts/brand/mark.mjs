// The Syntra mark and tile as SVG strings -- the same geometry as
// components/brand/DotMark.tsx (four linked pairs turning around a centre,
// on a Soft Violet tile), plus a heavier cut for tiny sizes.

const PAIRS = [0, 90, 180, 270];

/**
 * The mark in a 32-unit box.
 * - "regular": exactly DotMark's proportions (for 48px and up).
 * - "bold": for 16-32px. The hairline link would vanish and the small dot
 *   would smear at that size, so the dots grow, the link thickens, and the
 *   pairs move out slightly to keep the gaps open. Same silhouette.
 */
export function markPaths(weight = "regular", fill = "#fff") {
  const g =
    weight === "bold"
      ? { bx: 9.8, by: 9.8, br: 3.9, sx: 3.6, sy: 15.2, sr: 2.6, stroke: 1.9 }
      : { bx: 10.1, by: 10.3, br: 3.5, sx: 4.6, sy: 16, sr: 2.15, stroke: 1.1 };
  return PAIRS.map(
    (a) => `<g transform="rotate(${a} 16 16)">
  <line x1="${g.bx}" y1="${g.by}" x2="${g.sx}" y2="${g.sy}" stroke="${fill}" stroke-width="${g.stroke}" stroke-linecap="round"/>
  <circle cx="${g.bx}" cy="${g.by}" r="${g.br}" fill="${fill}"/>
  <circle cx="${g.sx}" cy="${g.sy}" r="${g.sr}" fill="${fill}"/>
</g>`
  ).join("\n");
}

/**
 * The tile: Soft Violet (#8F7CCE) lifting to Refined Violet (#7658D6) at
 * the foot -- the two violets of the system, in the direction the site's
 * primary button runs -- so the white mark holds its contrast on light and
 * dark browser chrome alike.
 *
 * shape: "rounded" (BrandTile's 30% corners, transparent outside),
 *        "square" (full bleed: iOS and maskable icons, the OS adds its own mask).
 * scale: how much of the tile the mark fills.
 */
export function tileSvg({ size = 32, shape = "rounded", weight = "regular", scale = 0.62 } = {}) {
  const r = shape === "rounded" ? 32 * 0.3 : 0;
  const m = 32 * scale;
  const o = (32 - m) / 2;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 32 32">
<defs>
  <linearGradient id="t" x1="0" y1="0" x2="0" y2="1">
    <stop offset="0" stop-color="#9886D6"/>
    <stop offset="1" stop-color="#7658D6"/>
  </linearGradient>
</defs>
<rect width="32" height="32" rx="${r}" fill="url(#t)"/>
<g transform="translate(${o} ${o}) scale(${scale})">
${markPaths(weight)}
</g>
</svg>`;
}
