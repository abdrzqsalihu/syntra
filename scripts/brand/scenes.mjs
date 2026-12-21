// Social-sharing scenes, as HTML rendered at their exact size by generate.mjs.
// Built from the site itself: the night sky of the landing page (its dark
// sky gradient, the sun glow and light shafts from the upper right, the
// hero's cloud shader), the headline treatment (Manrope, a light lead line
// over a semibold one), the brand tile, and the three stages in mono.

import { tileSvg } from "./mark.mjs";

const FONTS = `<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=JetBrains+Mono:wght@400;500&family=Manrope:wght@300;400;500;600;700&display=block" rel="stylesheet">`;

// Drawn at ~0.38x and scaled up, as on the site: the softness is the look.
// The hero's cloud shader (components/marketing/HeroClouds.tsx), with the
// banks moved right and along the foot so the type on the left sits in clear sky.
const FRAG = `
precision highp float;
uniform vec2 uRes; uniform float uTime; uniform vec2 uSun;
uniform vec3 uLit; uniform vec3 uShade; uniform vec3 uGlow; uniform float uAlpha;
float hash(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float noise(vec2 p){ vec2 i = floor(p), f = fract(p); vec2 u = f*f*(3.0-2.0*f);
  return mix(mix(hash(i), hash(i+vec2(1,0)), u.x), mix(hash(i+vec2(0,1)), hash(i+vec2(1,1)), u.x), u.y); }
float fbm(vec2 p){ float v=0.0, a=0.5; mat2 r=mat2(0.8,0.6,-0.6,0.8);
  for(int i=0;i<5;i++){ v+=a*noise(p); p=r*p*2.03+vec2(1.7,9.2); a*=0.5; } return v; }
void main(){
  vec2 uv = gl_FragCoord.xy / uRes; float aspect = uRes.x / uRes.y; vec2 a2 = vec2(aspect, 1.0);
  vec2 p = vec2(uv.x*aspect, uv.y) * 1.95; float t = uTime;
  vec2 q = vec2(fbm(p + vec2(0.0, t*0.018)), fbm(p + vec2(5.2,1.3) - t*0.013));
  vec2 w = p + 1.7*q + vec2(t*0.022, 0.0);
  float d = fbm(w);
  float right = smoothstep(0.78, 0.0, length((uv - vec2(1.04, 0.40)) * a2 * vec2(0.55, 1.05)));
  float bed = smoothstep(0.34, 0.0, uv.y) * smoothstep(0.05, 0.7, uv.x);
  float clear = smoothstep(0.0, 0.3, length((uv - vec2(0.27, 0.56)) * vec2(1.0, 1.55)) - 0.2);
  float shape = max(right, bed) * clear;
  float dens = smoothstep(0.5, 0.72, d + shape*0.6 - 0.2) * shape;
  vec2 toSun = normalize((uSun - uv) * a2);
  float d2 = fbm(w + toSun*0.11);
  float lit = clamp(0.5 + (d - d2)*4.2, 0.0, 1.0);
  lit *= mix(0.78, 1.0, smoothstep(0.35, 0.75, d));
  float sunNear = smoothstep(1.25, 0.0, length((uv - uSun) * a2));
  vec3 col = mix(uShade, uLit, lit) + uGlow * sunNear * lit * 0.55;
  float alpha = clamp(dens * uAlpha, 0.0, 1.0);
  gl_FragColor = vec4(col * alpha, alpha);
}`;

const CLOUDS = `
<script>
(function(){
  var c = document.getElementById("clouds"); var gl = c.getContext("webgl", { premultipliedAlpha: true, preserveDrawingBuffer: true });
  if (!gl) { window.__clouds = true; return; }
  function sh(t, s){ var x = gl.createShader(t); gl.shaderSource(x, s); gl.compileShader(x); return x; }
  var pr = gl.createProgram();
  gl.attachShader(pr, sh(gl.VERTEX_SHADER, "attribute vec2 a; void main(){ gl_Position = vec4(a,0.0,1.0); }"));
  gl.attachShader(pr, sh(gl.FRAGMENT_SHADER, ${JSON.stringify(FRAG)}));
  gl.linkProgram(pr); gl.useProgram(pr);
  var b = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, b);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1,-1,3,-1,-1,3]), gl.STATIC_DRAW);
  var l = gl.getAttribLocation(pr, "a"); gl.enableVertexAttribArray(l); gl.vertexAttribPointer(l, 2, gl.FLOAT, false, 0, 0);
  gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  function u(n){ return gl.getUniformLocation(pr, n); }
  gl.viewport(0, 0, c.width, c.height);
  gl.uniform2f(u("uRes"), c.width, c.height); gl.uniform1f(u("uTime"), 52.0);
  gl.uniform2f(u("uSun"), 0.86, 1.04);
  gl.uniform3f(u("uLit"), 0.66, 0.6, 0.88); gl.uniform3f(u("uShade"), 0.14, 0.12, 0.25);
  gl.uniform3f(u("uGlow"), 0.85, 0.82, 0.95); gl.uniform1f(u("uAlpha"), 0.85);
  gl.clearColor(0,0,0,0); gl.clear(gl.COLOR_BUFFER_BIT); gl.drawArrays(gl.TRIANGLES, 0, 3);
  window.__clouds = true;
})();
</script>`;

function scene({ w, h, status, lead, line, sub, strip = true }) {
  const tile = tileSvg({ size: 46, weight: "regular" });
  return `<!doctype html><html><head><meta charset="utf-8">${FONTS}
<style>
  html,body{margin:0;background:#17161d}
  #art{position:relative;width:${w}px;height:${h}px;overflow:hidden;font-family:Manrope,sans-serif;color:#F5F3F8;
    background:linear-gradient(180deg,#2c2549 0%,#221d37 34%,#1b1926 64%,#17161d 92%)}
  .layer{position:absolute;inset:0;pointer-events:none}
  .floor{background:radial-gradient(80% 42% at 50% 78%, rgb(143 124 206 / .18), transparent 72%)}
  .sun{position:absolute;left:86%;top:-8%;width:${Math.round(w * 0.9)}px;aspect-ratio:1;transform:translate(-50%,-50%);
    background:radial-gradient(closest-side, rgb(217 210 242 / .30) 0%, rgb(143 124 206 / .13) 40%, transparent 100%)}
  .rays{position:absolute;inset:0 -40px;background:repeating-conic-gradient(from 200deg at 92% -12%, transparent 0deg 5deg, rgb(217 210 242 / .055) 6deg 7deg, transparent 8deg 13deg);
    -webkit-mask-image:radial-gradient(80% 90% at 88% 0%, #000 0%, transparent 70%);mask-image:radial-gradient(80% 90% at 88% 0%, #000 0%, transparent 70%)}
  .vignette{background:radial-gradient(75% 75% at 50% 50%, transparent 50%, rgb(0 0 0 / .38) 100%);
    -webkit-mask-image:linear-gradient(180deg,#000 0%,#000 35%,transparent 75%);mask-image:linear-gradient(180deg,#000 0%,#000 35%,transparent 75%)}
  canvas{position:absolute;inset:0;width:100%;height:100%}
  .grain{opacity:.05;background-image:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='200' height='200'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.8' numOctaves='2' stitchTiles='stitch'/%3E%3CfeColorMatrix type='saturate' values='0'/%3E%3C/filter%3E%3Crect width='200' height='200' filter='url(%23n)'/%3E%3C/svg%3E")}
  .content{position:absolute;inset:0;padding:64px 76px;display:flex;flex-direction:column}
  .brand{display:flex;align-items:center;gap:14px;font-weight:700;font-size:27px;letter-spacing:-0.02em}
  .brand svg{display:block}
  .main{margin-top:auto;margin-bottom:auto;max-width:${Math.round(w * 0.7)}px}
  .status{display:flex;align-items:center;gap:10px;font-size:20px;font-weight:500;color:#AAA6B3;margin-bottom:22px}
  .status i{width:10px;height:10px;border-radius:99px;background:#8F7CCE;display:block}
  h1{margin:0;font-size:${h > 615 ? 68 : 64}px;line-height:1.0;letter-spacing:-0.048em;font-weight:600}
  h1 .lead{display:block;font-weight:300;color:#AAA6B3}
  .sub{margin-top:26px;font-size:22px;line-height:1.45;color:#AAA6B3;letter-spacing:-0.01em;max-width:720px;text-wrap:balance}
  .strip{display:flex;align-items:center;gap:18px;font-size:19px;font-weight:500;color:#AAA6B3}
  .strip b{font-family:'JetBrains Mono',monospace;font-weight:400;font-size:16px;color:#8E8998;margin-right:8px}
  .strip hr{width:40px;border:0;height:1px;background:rgb(255 255 255 / .2);margin:0}
</style></head><body>
<div id="art">
  <div class="layer floor"></div>
  <div class="sun"></div>
  <div class="rays"></div>
  <canvas id="clouds" width="${Math.round(w * 0.38)}" height="${Math.round(h * 0.38)}"></canvas>
  <div class="layer vignette"></div>
  <div class="layer grain"></div>
  <div class="content">
    <div class="brand">${tile}<span>Syntra</span></div>
    <div class="main">
      ${status ? `<div class="status"><i></i>${status}</div>` : ""}
      <h1><span class="lead">${lead}</span>${line}</h1>
      ${sub ? `<p class="sub">${sub}</p>` : ""}
    </div>
    ${
      strip
        ? `<div class="strip"><span><b>01</b>Schedule</span><hr><span><b>02</b>Meet</span><hr><span><b>03</b>Follow up</span></div>`
        : ""
    }
  </div>
</div>
${CLOUDS}
</body></html>`;
}

const SITE = { lead: "Video meetings for teams,", line: "with notes and tasks built in." };

export const scenes = [
  // the default share card for the site (Open Graph: WhatsApp, LinkedIn, Facebook, Slack...)
  { file: "og-image.png", w: 1200, h: 630, html: scene({ w: 1200, h: 630, ...SITE }) },
  // X/Twitter's summary_large_image, at its native 2:1
  { file: "twitter-image.png", w: 1200, h: 600, html: scene({ w: 1200, h: 600, ...SITE }) },
  // what a shared meeting link shows: an invitation, not the marketing line
  {
    file: "og-meeting.png",
    w: 1200,
    h: 630,
    html: scene({
      w: 1200,
      h: 630,
      status: "Meeting invitation",
      lead: "You're invited to",
      line: "a meeting on Syntra.",
      sub: "Open the link to join from your browser. You don't need an account.",
      strip: false,
    }),
  },
];
