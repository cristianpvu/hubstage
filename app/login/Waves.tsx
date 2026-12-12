"use client";

import { useEffect, useRef } from "react";

// Animația de la login (design/design/login.html + assets/login.js): culoarea trece lin, în OKLab, prin culori de
// eveniment (4 s pe fiecare, 2,6 s trecerea) și scrie --accent; valurile sunt un mănunchi de linii care nu se încrucișează.
const PAL = ["#7B5CFF", "#3D6BFF", "#00B3C7", "#12A877", "#FF6B1A", "#F2384A", "#FF4F8B"];
const HOLD = 4000, FADE = 2600;

type V3 = [number, number, number];
const h2r = (h: string): V3 => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255) as V3;
const lin = (c: number) => (c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));
const gam = (c: number) => { c = Math.max(0, Math.min(1, c)); return c <= 0.0031308 ? c * 12.92 : 1.055 * Math.pow(c, 1 / 2.4) - 0.055; };
function toLab([R, G, B]: V3): V3 {
  const r = lin(R), g = lin(G), b = lin(B);
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b), m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b), s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s];
}
function fromLab(L: V3): V3 {
  const l = Math.pow(L[0] + 0.3963377774 * L[1] + 0.2158037573 * L[2], 3), m = Math.pow(L[0] - 0.1055613458 * L[1] - 0.0638541728 * L[2], 3), s = Math.pow(L[0] - 0.0894841775 * L[1] - 1.291485548 * L[2], 3);
  return [gam(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s) * 255, gam(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s) * 255, gam(-0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s) * 255];
}
const hex = (c: V3) => "#" + c.map((v) => Math.round(v).toString(16).padStart(2, "0")).join("");
const tint = (c: V3, k: number, a: number) => `rgba(${c.map((v) => Math.round(v + (255 - v) * k)).join(",")},${a})`;

export function Waves() {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const cv = ref.current!;
    const c = cv.getContext("2d")!;
    const root = document.documentElement;
    const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const LAB = PAL.map((h) => toLab(h2r(h)));
    const cyc = HOLD + FADE;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    let W = 0, H = 0, raf = 0;
    const fit = () => { const r = cv.getBoundingClientRect(); W = r.width; H = r.height; cv.width = W * dpr; cv.height = H * dpr; c.setTransform(dpr, 0, 0, dpr, 0, 0); };
    fit();
    addEventListener("resize", fit);
    const t0 = performance.now();

    const frame = (now: number) => {
      try {
        const ms = Math.max(0, now - t0);
        const el = ms % (cyc * PAL.length), i = Math.min(PAL.length - 1, Math.floor(el / cyc)), p = el - i * cyc;
        let k = p < HOLD ? 0 : (p - HOLD) / FADE;
        k = 0.5 - 0.5 * Math.cos(Math.PI * k);
        const A = LAB[i], B = LAB[(i + 1) % PAL.length];
        const rgb = fromLab([A[0] + (B[0] - A[0]) * k, A[1] + (B[1] - A[1]) * k, A[2] + (B[2] - A[2]) * k]);
        root.style.setProperty("--accent", hex(rgb));
        const a = rgb.map(Math.round).join(",");
        const t = ms / 1000;

        c.fillStyle = "#120E16"; c.fillRect(0, 0, W, H);
        // Fiecare linie = centru + o·lățime, cu o în [-1,1] crescător; răsucirea păstrează derivata pozitivă,
        // deci liniile nu se încrucișează și marginile (o = ±1) rămân limita undei.
        const L = 46, step = 6;
        c.globalCompositeOperation = "lighter";
        const cx: number[] = [], wx: number[] = [], sx: number[] = [];
        for (let x = 0; x <= W + step; x += step) {
          const q = x / W, tap = Math.sin(Math.min(1, q) * Math.PI);
          cx.push(H * 0.5 + H * (0.105 * Math.sin(q * 5.2 + t * 0.8) + 0.055 * Math.sin(q * 2.1 - t * 0.35)) * (0.35 + 0.65 * tap));
          wx.push(H * (0.13 + 0.08 * tap + 0.04 * Math.sin(q * 3.4 - t * 0.6) * tap));
          sx.push(Math.sin(q * 7 + t * 1.3));
        }
        for (let j = 0; j < L; j++) {
          const o = (j / (L - 1)) * 2 - 1, al = 0.14 + 0.62 * Math.pow(1 - o * o, 1.2), tw = 0.25 * o * (1 - o * o);
          c.strokeStyle = j % 3 ? `rgba(${a},${al})` : tint(rgb, 0.6, al * 0.9);
          c.lineWidth = j === 0 || j === L - 1 ? 1.6 : j % 7 ? 1 : 1.8;
          c.beginPath();
          for (let n = 0, x = 0; n < cx.length; n++, x += step) { const y = cx[n] + wx[n] * (o + tw * sx[n]); if (n) c.lineTo(x, y); else c.moveTo(x, y); }
          c.stroke();
        }
        c.globalCompositeOperation = "source-over";
        const v = c.createLinearGradient(0, 0, W, 0);
        v.addColorStop(0, "rgba(18,14,22,.9)"); v.addColorStop(0.15, "rgba(18,14,22,0)"); v.addColorStop(0.85, "rgba(18,14,22,0)"); v.addColorStop(1, "rgba(18,14,22,.9)");
        c.fillStyle = v; c.fillRect(0, 0, W, H);
      } finally {
        if (!reduce) raf = requestAnimationFrame(frame); // un cadru greșit nu oprește ciclul
      }
    };
    raf = requestAnimationFrame(frame);
    return () => { cancelAnimationFrame(raf); removeEventListener("resize", fit); root.style.removeProperty("--accent"); };
  }, []);
  return <canvas ref={ref} />;
}
