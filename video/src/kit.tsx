import React from "react";
import { AbsoluteFill, Easing, Img, interpolate, spring, staticFile, useCurrentFrame, useVideoConfig, continueRender, delayRender } from "remotion";
import { loadFont as loadFigtree } from "@remotion/google-fonts/Figtree";
import fonts from "./fonts.json";

const { fontFamily: FIG } = loadFigtree("normal", { weights: ["400", "500", "600", "700"], subsets: ["latin", "latin-ext"] });

// Culorile și fonturile aplicației (app/styles/app.css).
export const C = {
  accent: "#7B5CFF", bg: "#120E16", s1: "#1B1621", s2: "#231C2A", l: "#2E2735", t: "#F3EEF5", m: "#9C92A6", d: "#635A6C",
  ok: "#5FE0B5", amb: "#FFB86B", bad: "#FF5C6C", ev: "#7CC8FF", blue: "#3D6BFF",
};
export const DISP = "BigShoulders, sans-serif";
export const BODY = `${FIG}, sans-serif`;
export const clamp = { extrapolateLeft: "clamp", extrapolateRight: "clamp" } as const;
export const ease = Easing.bezier(0.22, 1, 0.36, 1);

const fontHandle = typeof window !== "undefined" ? delayRender("fonturi") : 0;
if (typeof document !== "undefined") {
  const css = (fonts as [string, string, string][]).map(([f, w, ur]) => `@font-face{font-family:BigShoulders;font-weight:${w};src:url(${staticFile(`fonts/${f}`)}) format("woff2");unicode-range:${ur}}`).join("\n");
  const st = document.createElement("style");
  st.textContent = css;
  document.head.appendChild(st);
  Promise.all((fonts as [string, string, string][]).map(([, w]) => document.fonts.load(`${w} 40px BigShoulders`, "ĂÂÎȘȚăâîșț"))).then(() => continueRender(fontHandle));
}

export const Bg: React.FC<{ glow?: string; children?: React.ReactNode }> = ({ glow = C.accent, children }) => (
  <AbsoluteFill style={{ background: `radial-gradient(1100px 600px at 80% -10%, ${glow}33, transparent 70%), radial-gradient(900px 600px at 0% 110%, ${C.blue}22, transparent 70%), ${C.bg}`, fontFamily: BODY, color: C.t }}>
    {children}
  </AbsoluteFill>
);

export const Logo: React.FC<{ size: number; color?: string; bar?: number }> = ({ size, color = C.t, bar = 1 }) => (
  <span style={{ fontFamily: DISP, fontWeight: 900, fontSize: size, color, display: "inline-flex", alignItems: "baseline", lineHeight: 1, letterSpacing: "0.01em" }}>
    HUB
    <span style={{ position: "relative", marginLeft: "0.03em" }}>
      STAGE
      <span style={{ position: "absolute", left: "-0.04em", bottom: "-0.1em", height: "0.13em", width: `calc((100% + 0.08em) * ${bar})`, background: C.accent }} />
    </span>
  </span>
);

/** Intră de jos, cu întârziere în cadre. */
export const useIn = (delay = 0, dur = 18) => {
  const f = useCurrentFrame();
  return interpolate(f - delay, [0, dur], [0, 1], { ...clamp, easing: ease });
};
export const Rise: React.FC<{ delay?: number; children: React.ReactNode; y?: number; style?: React.CSSProperties }> = ({ delay = 0, children, y = 40, style }) => {
  const p = useIn(delay);
  return <div style={{ opacity: p, transform: `translateY(${(1 - p) * y}px)`, ...style }}>{children}</div>;
};

export const Kicker: React.FC<{ children: React.ReactNode; delay?: number; color?: string }> = ({ children, delay = 0, color = C.accent }) => (
  <Rise delay={delay} y={16}><div style={{ fontSize: 22, letterSpacing: "0.18em", textTransform: "uppercase", fontWeight: 700, color }}>{children}</div></Rise>
);

// ───────────── capturi cu „cameră” ─────────────
export type View = { x: number; y: number; w: number }; // în pixelii capturii (1440×900), înălțimea = w·9/16
export type Key = { at: number; v: View };
export type Box = { x: number; y: number; w: number; h: number };
export const FULL: View = { x: -40, y: 0, w: 1520 };

const lerpView = (keys: Key[], t: number): View => {
  if (t <= keys[0].at) return keys[0].v;
  for (let i = 1; i < keys.length; i++) {
    if (t <= keys[i].at) {
      const a = keys[i - 1], b = keys[i];
      const p = ease((t - a.at) / (b.at - a.at));
      return { x: a.v.x + (b.v.x - a.v.x) * p, y: a.v.y + (b.v.y - a.v.y) * p, w: a.v.w + (b.v.w - a.v.w) * p };
    }
  }
  return keys[keys.length - 1].v;
};
/** Încadrează un dreptunghi din captură, cu margine. */
export const fit = (b: Box, pad = 60): View => {
  const w = Math.max(b.w + pad * 2, ((b.h + pad * 2) * 16) / 9);
  return { x: b.x + b.w / 2 - w / 2, y: b.y + b.h / 2 - (w * 9) / 16 / 2, w };
};

export type Mark = { box: Box; from: number; to?: number; label?: string; color?: string; side?: "top" | "bottom" };

/** Captura aplicației, cu o cameră care se mișcă între cadre-cheie (t în cadre de la începutul scenei) și evidențieri. */
export const Shot: React.FC<{ src: string; keys: Key[]; marks?: Mark[]; dim?: boolean }> = ({ src, keys, marks = [], dim = true }) => {
  const f = useCurrentFrame();
  const { width } = useVideoConfig();
  const v = lerpView(keys, f);
  const s = width / v.w;
  const enter = interpolate(f, [0, 16], [0, 1], { ...clamp, easing: ease });
  const tx = (x: number) => (x - v.x) * s, ty = (y: number) => (y - v.y) * s;
  return (
    <AbsoluteFill style={{ opacity: enter, transform: `scale(${1.04 - 0.04 * enter})` }}>
      <div style={{ position: "absolute", left: tx(0), top: ty(0), width: 1440 * s, height: 900 * s, borderRadius: 18 * s, overflow: "hidden", boxShadow: "0 40px 120px rgba(0,0,0,.6)", outline: `1px solid ${C.l}` }}>
        <Img src={staticFile(`shots/${src}.png`)} style={{ width: "100%", height: "100%" }} />
      </div>
      {marks.map((m, i) => {
        const p = interpolate(f, [m.from, m.from + 12], [0, 1], { ...clamp, easing: ease });
        const out = m.to != null ? interpolate(f, [m.to, m.to + 10], [1, 0], clamp) : 1;
        if (p <= 0 || out <= 0) return null;
        const col = m.color ?? C.accent;
        const x = tx(m.box.x) - 10, y = ty(m.box.y) - 10, w = m.box.w * s + 20, h = m.box.h * s + 20;
        return (
          <React.Fragment key={i}>
            {dim ? <div style={{ position: "absolute", inset: 0, opacity: 0.55 * p * out, background: "rgba(10,7,14,.9)", clipPath: `polygon(0 0,100% 0,100% 100%,0 100%,0 0,${x}px ${y}px,${x}px ${y + h}px,${x + w}px ${y + h}px,${x + w}px ${y}px,${x}px ${y}px)` }} /> : null}
            <div style={{ position: "absolute", left: x, top: y, width: w, height: h, borderRadius: 16, border: `3px solid ${col}`, boxShadow: `0 0 0 ${8 * p}px ${col}33, 0 0 40px ${col}66`, opacity: out, transform: `scale(${1.06 - 0.06 * p})` }} />
            {m.label ? (
              <div style={{ position: "absolute", left: x, top: m.side === "bottom" ? y + h + 14 : y - 64, opacity: p * out, transform: `translateY(${(1 - p) * 10}px)`, background: col, color: col === C.ok || col === C.amb ? C.bg : "#fff", fontWeight: 700, fontSize: 28, padding: "8px 18px", borderRadius: 12, whiteSpace: "nowrap" }}>{m.label}</div>
            ) : null}
          </React.Fragment>
        );
      })}
    </AbsoluteFill>
  );
};

// ───────────── biletul de 200 de lei (firul roșu al filmului) ─────────────
export type Part = "taxe" | "comision" | "platforma" | "cont";
export const PARTS: { id: Part; label: string; lei: number; color: string }[] = [
  { id: "taxe", label: "taxe", lei: 80, color: C.bad },
  { id: "comision", label: "comision", lei: 12, color: C.m },
  { id: "platforma", label: "la platformă", lei: 63, color: C.blue },
  { id: "cont", label: "în cont", lei: 45, color: C.ok },
];

/** Biletul mic din colț: arată partea din cei 200 de lei despre care vorbim acum. */
export const Meter: React.FC<{ on?: Part[]; note?: string }> = ({ on = [], note }) => {
  const p = useIn(6, 20);
  return (
    <div style={{ position: "absolute", right: 48, top: 40, opacity: p, transform: `translateY(${(1 - p) * -20}px)`, display: "flex", alignItems: "stretch", filter: "drop-shadow(0 16px 40px rgba(0,0,0,.6))" }}>
      <div style={{ background: "linear-gradient(135deg,#251c30,#17121d)", border: "1px solid #3a3045", borderRight: "none", borderRadius: "14px 0 0 14px", padding: "14px 18px 16px", width: 330 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline" }}>
          <span style={{ fontSize: 14, letterSpacing: "0.16em", color: C.m, fontWeight: 700 }}>BILET</span>
          <span style={{ fontFamily: DISP, fontWeight: 900, fontSize: 34 }}>200 lei</span>
        </div>
        <div style={{ display: "flex", height: 12, borderRadius: 6, overflow: "hidden", gap: 2, marginTop: 8 }}>
          {PARTS.map((x) => <div key={x.id} style={{ flex: x.lei, background: x.color, opacity: on.length === 0 || on.includes(x.id) ? 1 : 0.18 }} />)}
        </div>
        <div style={{ fontSize: 17, marginTop: 8, color: C.t, fontWeight: 600, minHeight: 22 }}>{note ?? PARTS.filter((x) => on.includes(x.id)).map((x) => `${x.lei} lei ${x.label}`).join(" · ")}</div>
      </div>
      <div style={{ width: 54, background: "linear-gradient(135deg,#251c30,#17121d)", border: "1px solid #3a3045", borderLeft: "2px dashed #4a3f58", borderRadius: "0 14px 14px 0", display: "grid", placeItems: "center" }}>
        <div style={{ width: 22, height: 60, background: `repeating-linear-gradient(0deg, ${C.t} 0 2px, transparent 2px 5px, ${C.t} 5px 6px, transparent 6px 9px)`, opacity: 0.7 }} />
      </div>
    </div>
  );
};

/** Subtitrarea: textul replicii, câte o propoziție, sincron cu vocea (împărțit după lungime). */
export const Captions: React.FC<{ text: string; start: number; dur: number }> = ({ text, start, dur }) => {
  const f = useCurrentFrame();
  const parts = text.match(/[^.?!:]+[.?!:]*/g)?.map((s) => s.trim()).filter(Boolean) ?? [text];
  const total = parts.reduce((a, s) => a + s.length, 0);
  let acc = 0;
  const t = f - start;
  if (t < 0 || t > dur + 8) return null;
  const idx = parts.findIndex((s) => { acc += s.length; return t <= (acc / total) * dur; });
  const cur = parts[idx === -1 ? parts.length - 1 : idx];
  return (
    <div style={{ position: "absolute", left: 0, right: 0, bottom: 54, display: "flex", justifyContent: "center", pointerEvents: "none" }}>
      <div style={{ maxWidth: 1400, textAlign: "center", fontFamily: BODY, fontSize: 36, fontWeight: 600, lineHeight: 1.3, color: C.t, background: "rgba(14,10,18,.82)", padding: "12px 26px", borderRadius: 14, boxShadow: "0 10px 40px rgba(0,0,0,.4)" }}>{cur}</div>
    </div>
  );
};

export const Pop: React.FC<{ delay?: number; children: React.ReactNode; style?: React.CSSProperties }> = ({ delay = 0, children, style }) => {
  const f = useCurrentFrame();
  const { fps } = useVideoConfig();
  const s = spring({ frame: f - delay, fps, config: { damping: 14, stiffness: 160 } });
  return <div style={{ transform: `scale(${s})`, opacity: Math.min(1, s * 1.5), ...style }}>{children}</div>;
};

/** Marcajul cerut de regulament (Art. 9.2, Regulamentul UE 2024/1689): vocea e generată cu AI. */
export const AiLabel: React.FC = () => (
  <div style={{ position: "absolute", right: 32, bottom: 16, fontFamily: BODY, fontSize: 18, fontWeight: 500, color: C.m, background: "rgba(14,10,18,.7)", padding: "4px 12px", borderRadius: 8, pointerEvents: "none" }}>
    Voce generată cu AI (ElevenLabs)
  </div>
);
