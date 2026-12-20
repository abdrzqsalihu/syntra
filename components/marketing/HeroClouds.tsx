"use client";

import { useEffect, useRef } from "react";

/**
 * The hero's clouds: a small WebGL fragment shader, not shapes. Domain-warped
 * fractal noise gives real billowing forms; each pixel is lit by comparing
 * its density with a sample taken toward the sun, so edges facing the light
 * turn bright and the far sides fall into the sky's own violet -- the silver
 * lining is computed, not drawn. The clouds gather to the sides and along
 * the bottom, leave the headline in clear sky, and drift slowly; the pointer
 * nudges them a little, for depth.
 *
 * Cheap by design: drawn at about a third of the display resolution (the
 * softness is the look), at 30fps, paused off-screen and in hidden tabs, one
 * still frame for reduced motion. Day and night colours switch with the
 * theme -- the page's sweep from the sun is the transition. Without WebGL
 * the sky simply stays clear.
 */

const VERT = `attribute vec2 a; void main(){ gl_Position = vec4(a, 0.0, 1.0); }`;

const FRAG = `
precision mediump float;
uniform vec2 uRes;
uniform float uTime;
uniform vec2 uSun;
uniform vec2 uPointer;
uniform vec3 uLit;
uniform vec3 uShade;
uniform vec3 uGlow;
uniform float uAlpha;

float hash(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float noise(vec2 p){
  vec2 i = floor(p), f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x), u.y);
}
float fbm(vec2 p){
  float v = 0.0, a = 0.5;
  mat2 r = mat2(0.8, 0.6, -0.6, 0.8);
  for (int i = 0; i < 5; i++) { v += a * noise(p); p = r * p * 2.03 + vec2(1.7, 9.2); a *= 0.5; }
  return v;
}

void main(){
  vec2 uv = gl_FragCoord.xy / uRes;          // 0..1, y up
  float aspect = uRes.x / uRes.y;
  vec2 p = vec2(uv.x * aspect, uv.y) * 1.95 + uPointer * 0.05;
  float t = uTime;

  // domain warp: slow internal churn plus a steady drift
  vec2 q = vec2(fbm(p + vec2(0.0, t * 0.018)), fbm(p + vec2(5.2, 1.3) - t * 0.013));
  vec2 w = p + 1.7 * q + vec2(t * 0.022, 0.0);
  float d = fbm(w);

  // where the clouds live: a bank opposite the sun (upper left), one under it
  // (lower right), a bed along the bottom; the headline stays in clear sky
  vec2 a2 = vec2(aspect, 1.0);
  float left  = smoothstep(0.7, 0.0, length((uv - vec2(0.03, 0.6)) * a2 * vec2(0.55, 1.05)));
  float right = smoothstep(0.58, 0.0, length((uv - vec2(0.97, 0.38)) * a2 * vec2(0.66, 1.2)));
  float bed   = smoothstep(0.34, 0.0, uv.y);
  // on tall, narrow screens the text column covers more of the sky: widen and lengthen the clear patch
  float wide = smoothstep(0.7, 1.4, aspect);
  float clear = smoothstep(0.0, 0.26, length((uv - vec2(0.5, mix(0.6, 0.64, wide))) * vec2(mix(0.55, 1.0, wide), mix(1.05, 1.9, wide))) - 0.2);
  float shape = max(max(left, right), bed) * clear;

  float dens = smoothstep(0.5, 0.72, d + shape * 0.6 - 0.2) * shape;

  // light: compare with a sample stepped toward the sun
  vec2 toSun = normalize((uSun - uv) * a2);
  float d2 = fbm(w + toSun * 0.11);
  float lit = clamp(0.5 + (d - d2) * 4.2, 0.0, 1.0);
  // a little weight underneath: each form darkens toward its base
  lit *= mix(0.78, 1.0, smoothstep(0.35, 0.75, d));
  float sunNear = smoothstep(1.25, 0.0, length((uv - uSun) * a2));
  vec3 col = mix(uShade, uLit, lit);
  col += uGlow * sunNear * lit * 0.55;

  float alpha = clamp(dens * uAlpha, 0.0, 1.0);
  gl_FragColor = vec4(col * alpha, alpha);   // premultiplied
}`;

type Palette = { lit: number[]; shade: number[]; glow: number[]; alpha: number };
const DAY: Palette = { lit: [1, 0.99, 0.985], shade: [0.62, 0.56, 0.86], glow: [1, 0.88, 0.8], alpha: 0.95 };
const NIGHT: Palette = { lit: [0.66, 0.6, 0.88], shade: [0.14, 0.12, 0.25], glow: [0.85, 0.82, 0.95], alpha: 0.8 };

function isLight() {
  const t = document.documentElement.dataset.theme;
  return t === "light" || (t === "system" && window.matchMedia("(prefers-color-scheme: light)").matches);
}

export default function HeroClouds({ className }: { className?: string }) {
  const canvas = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const el = canvas.current;
    if (!el) return;
    const gl = el.getContext("webgl", { premultipliedAlpha: true, alpha: true, antialias: false });
    if (!gl) return;

    const compile = (type: number, src: string) => {
      const s = gl.createShader(type)!;
      gl.shaderSource(s, src);
      gl.compileShader(s);
      return s;
    };
    const prog = gl.createProgram()!;
    gl.attachShader(prog, compile(gl.VERTEX_SHADER, VERT));
    gl.attachShader(prog, compile(gl.FRAGMENT_SHADER, FRAG));
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) return;
    gl.useProgram(prog);

    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    const loc = gl.getAttribLocation(prog, "a");
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);

    const u = (n: string) => gl.getUniformLocation(prog, n);
    const U = { res: u("uRes"), time: u("uTime"), sun: u("uSun"), pointer: u("uPointer"), lit: u("uLit"), shade: u("uShade"), glow: u("uGlow"), alpha: u("uAlpha") };

    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const target = { ...(isLight() ? DAY : NIGHT) };
    const cur = { lit: [...target.lit], shade: [...target.shade], glow: [...target.glow], alpha: target.alpha };
    const pointer = { x: 0, y: 0, tx: 0, ty: 0 };
    let visible = true;
    let raf = 0;
    let last = 0;
    const t0 = performance.now() - 40_000; // start mid-drift, not at the noise origin

    const size = () => {
      const r = el.getBoundingClientRect();
      const k = Math.min(window.devicePixelRatio || 1, 1.5) * 0.36;
      el.width = Math.max(2, Math.round(r.width * k));
      el.height = Math.max(2, Math.round(r.height * k));
      gl.viewport(0, 0, el.width, el.height);
    };

    const draw = (now: number) => {
      const mix = (a: number[], b: number[]) => a.forEach((v, i) => (a[i] = v + (b[i] - v) * 0.08));
      mix(cur.lit, target.lit);
      mix(cur.shade, target.shade);
      mix(cur.glow, target.glow);
      cur.alpha += (target.alpha - cur.alpha) * 0.08;
      pointer.x += (pointer.tx - pointer.x) * 0.04;
      pointer.y += (pointer.ty - pointer.y) * 0.04;

      gl.uniform2f(U.res, el.width, el.height);
      gl.uniform1f(U.time, (now - t0) / 1000);
      gl.uniform2f(U.sun, 0.84, 1.02); // the sun, high on the right, as the CSS sun sits
      gl.uniform2f(U.pointer, pointer.x, pointer.y);
      gl.uniform3fv(U.lit, cur.lit);
      gl.uniform3fv(U.shade, cur.shade);
      gl.uniform3fv(U.glow, cur.glow);
      gl.uniform1f(U.alpha, cur.alpha);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    };

    const loop = (now: number) => {
      raf = 0;
      if (!visible || document.hidden) return;
      if (now - last >= 33) {
        last = now;
        draw(now);
      }
      raf = requestAnimationFrame(loop);
    };
    const wake = () => {
      if (reduce) return draw(performance.now());
      if (!raf) raf = requestAnimationFrame(loop);
    };

    size();
    draw(performance.now());
    wake();

    const ro = new ResizeObserver(() => (size(), draw(performance.now())));
    ro.observe(el);
    const io = new IntersectionObserver(([e]) => ((visible = e.isIntersecting), visible && wake()));
    io.observe(el);
    // The page reveals the new theme itself (a sweep from the sun), so the
    // clouds take their new colours at once rather than lagging behind it.
    const onTheme = () => {
      Object.assign(target, isLight() ? DAY : NIGHT);
      Object.assign(cur, { lit: [...target.lit], shade: [...target.shade], glow: [...target.glow], alpha: target.alpha });
      draw(performance.now());
    };
    // the theme is applied to <html>; follow it however it changes
    const mo = new MutationObserver(onTheme);
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
    const mq = window.matchMedia("(prefers-color-scheme: light)");
    mq.addEventListener("change", onTheme);
    const onVis = () => !document.hidden && wake();
    document.addEventListener("visibilitychange", onVis);
    const onMove = (e: PointerEvent) => {
      if (e.pointerType !== "mouse") return;
      pointer.tx = e.clientX / window.innerWidth - 0.5;
      pointer.ty = 0.5 - e.clientY / window.innerHeight;
    };
    window.addEventListener("pointermove", onMove, { passive: true });

    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      io.disconnect();
      mo.disconnect();
      mq.removeEventListener("change", onTheme);
      document.removeEventListener("visibilitychange", onVis);
      window.removeEventListener("pointermove", onMove);
    };
  }, []);

  return <canvas ref={canvas} aria-hidden className={className} />;
}
