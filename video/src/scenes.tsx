import React from "react";
import { AbsoluteFill, Sequence, interpolate, useCurrentFrame, useVideoConfig, spring } from "remotion";
import { Bg, BODY, C, DISP, FULL, Kicker, Logo, Meter, PARTS, Pop, Rise, Shot, clamp, ease, fit, type Box } from "./kit";
import R from "./rects.json";

const r = R as unknown as Record<string, Record<string, Box>>;
type S = { dur: number };

// ───────────── biletul mare ─────────────
const Ticket: React.FC<{ scale?: number; torn?: number; price?: string }> = ({ scale = 1, torn = 0, price = "200 lei" }) => (
  <div style={{ display: "flex", transform: `scale(${scale})`, filter: "drop-shadow(0 50px 90px rgba(0,0,0,.65))" }}>
    <div style={{ width: 760, height: 380, background: "linear-gradient(135deg,#271d33,#16111c)", border: "1px solid #3d3249", borderRight: "none", borderRadius: "30px 0 0 30px", padding: "44px 52px", display: "flex", flexDirection: "column", position: "relative" }}>
      <div style={{ fontSize: 20, letterSpacing: "0.2em", color: C.m, fontWeight: 700 }}>BILET · NOPȚI ALBE · ROMEXPO · 28.02</div>
      <div style={{ fontFamily: DISP, fontWeight: 900, fontSize: 210, lineHeight: 0.9, marginTop: 30 }}>{price}</div>
      <div style={{ marginTop: "auto", display: "flex", gap: 40, fontSize: 18, color: C.m, letterSpacing: "0.12em" }}><span>GENERAL</span><span>ACCES 22:00</span></div>
    </div>
    <div style={{ width: 170, height: 380, background: "linear-gradient(135deg,#271d33,#16111c)", border: "1px solid #3d3249", borderLeft: "3px dashed #54476a", borderRadius: "0 30px 30px 0", display: "grid", placeItems: "center", transform: `translateX(${torn * 60}px) rotate(${torn * 8}deg)` }}>
      <div style={{ width: 70, height: 230, background: `repeating-linear-gradient(0deg, ${C.t} 0 4px, transparent 4px 9px, ${C.t} 9px 11px, transparent 11px 16px)`, opacity: 0.8 }} />
    </div>
  </div>
);

// 1 · cârligul
export const Hook: React.FC<S> = ({ dur }) => {
  const f = useCurrentFrame();
  const { fps } = useVideoConfig();
  const s = spring({ frame: f, fps, config: { damping: 16, stiffness: 90 } });
  return (
    <Bg>
      <AbsoluteFill style={{ alignItems: "center", justifyContent: "center", flexDirection: "column", gap: 70 }}>
        <div style={{ transform: `translateY(${(1 - s) * 300}px) rotate(${(1 - s) * -8}deg)`, opacity: s }}><Ticket /></div>
        <div style={{ textAlign: "center" }}>
          <Rise delay={50}><div style={{ fontFamily: DISP, fontWeight: 900, fontSize: 96, lineHeight: 1 }}>Câți bani ajung la organizator?</div></Rise>
          <Rise delay={Math.round(dur * 0.66)}><div style={{ fontFamily: DISP, fontWeight: 900, fontSize: 96, lineHeight: 1.1, color: C.accent }}>Și când?</div></Rise>
        </div>
      </AbsoluteFill>
    </Bg>
  );
};

// 2 · taxele se desprind din bilet
const TAXES = [
  ["TVA", "ANAF", "25 mar"], ["Drepturi de autor", "UCMR-ADA", "30 mar"], ["Interpreți și producători", "CREDIDAM · UPFR", "5 mar"],
  ["Timbrul muzical", "Ministerul Culturii", "20 mar"], ["Impozitul pe spectacole", "primăria", "10 mar"],
];
export const Taxes: React.FC<S> = ({ dur }) => {
  const f = useCurrentFrame();
  const cut = interpolate(f, [10, 40], [0, 1], { ...clamp, easing: ease });
  const n = Math.round(interpolate(f, [12, 50], [0, 80], clamp));
  return (
    <Bg glow={C.bad}>
      <Meter on={["taxe"]} />
      <AbsoluteFill style={{ padding: "120px 110px" }}>
        <Kicker color={C.bad}>Problema · 1</Kicker>
        <div style={{ display: "flex", height: 70, marginTop: 36, width: 1700 }}>
          <div style={{ flex: 80, background: C.bad, transform: `translateY(${cut * 26}px)`, borderRadius: 16, display: "flex", alignItems: "center", paddingLeft: 26, fontFamily: DISP, fontWeight: 900, fontSize: 44, color: "#fff" }}>{n} lei</div>
          <div style={{ flex: 120, background: "#2c2436", borderRadius: 16, display: "flex", alignItems: "center", justifyContent: "flex-end", paddingRight: 26, fontFamily: DISP, fontWeight: 800, fontSize: 40, color: C.m, marginLeft: cut * 14 }}>120 lei</div>
        </div>
        <div style={{ display: "flex", gap: 80, marginTop: 70, alignItems: "flex-start" }}>
          <div style={{ width: 640 }}>
            <Rise delay={20}><div style={{ fontFamily: DISP, fontWeight: 900, fontSize: 150, lineHeight: 0.9, color: C.bad }}>80 lei</div></Rise>
            <Rise delay={30}><div style={{ fontSize: 40, fontWeight: 600, marginTop: 18, lineHeight: 1.25 }}>pleacă la stat, din încasări, nu din profit.</div></Rise>
            <Rise delay={60}><div style={{ fontSize: 22, color: C.m, marginTop: 30 }}>„Dai 200 de lei pe un bilet, iar 80 de lei merg la taxe.” · Andrei Șelaru (Selly), în Parlament</div></Rise>
          </div>
          <div style={{ flex: 1, display: "flex", flexDirection: "column", gap: 16 }}>
            {TAXES.map(([what, who, when], i) => (
              <Rise key={what} delay={34 + i * Math.round(dur * 0.07)} y={30}>
                <div style={{ display: "flex", alignItems: "center", gap: 22, background: C.s1, border: `1px solid ${C.l}`, borderLeft: `4px solid ${C.bad}`, borderRadius: 16, padding: "18px 26px" }}>
                  <div style={{ flex: 1 }}><div style={{ fontSize: 32, fontWeight: 700 }}>{what}</div><div style={{ fontSize: 22, color: C.m }}>{who}</div></div>
                  <div style={{ fontFamily: DISP, fontWeight: 800, fontSize: 40, color: C.amb }}>{when}</div>
                </div>
              </Rise>
            ))}
          </div>
        </div>
      </AbsoluteFill>
    </Bg>
  );
};

// 3 · restul stă la platforme, apoi haosul din Excel
const PLATS = [
  ["iaBilet", C.accent, "link public", "după eveniment"], ["Eventim", C.ev, "PDF", "30 de zile"],
  ["Entertix", C.amb, "Excel", "15 zile"], ["Roticket", C.ok, "captură", "14 zile"],
] as const;
export const Platforms: React.FC<S> = ({ dur }) => {
  const f = useCurrentFrame();
  const chaos = interpolate(f, [dur * 0.55, dur * 0.65], [0, 1], { ...clamp, easing: ease });
  return (
    <Bg glow={C.blue}>
      <Meter on={["comision", "platforma", "cont"]} note="120 lei · la 4 platforme" />
      <AbsoluteFill style={{ padding: "120px 110px" }}>
        <Kicker color={C.ev}>Problema · 2</Kicker>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: 26, marginTop: 40, opacity: 1 - chaos * 0.75, transform: `scale(${1 - chaos * 0.12}) translateY(${-chaos * 60}px)` }}>
          {PLATS.map(([n, col, fmt, hold], i) => (
            <Pop key={n} delay={8 + i * 7}>
              <div style={{ background: C.s1, border: `1px solid ${C.l}`, borderTop: `5px solid ${col}`, borderRadius: 20, padding: "30px 30px 34px", height: 400, display: "flex", flexDirection: "column" }}>
                <div style={{ fontFamily: DISP, fontWeight: 900, fontSize: 64 }}>{n}</div>
                <div style={{ fontSize: 22, color: C.m, marginTop: 12 }}>raportul vine ca</div>
                <div style={{ fontFamily: "Courier New, monospace", fontSize: 34, marginTop: 4 }}>{fmt}</div>
                <div style={{ marginTop: "auto", fontSize: 22, color: C.m }}>banii vin</div>
                <div style={{ fontFamily: DISP, fontWeight: 800, fontSize: 52, color: col }}>{hold}</div>
              </div>
            </Pop>
          ))}
        </div>
        {chaos > 0 ? <Excel p={chaos} /> : null}
      </AbsoluteFill>
    </Bg>
  );
};
const Excel: React.FC<{ p: number }> = ({ p }) => {
  const f = useCurrentFrame();
  const cells = ["iaBilet", "3.420", "=B2*0,055", "#REF!", "Eventim", "1.980", "6,5%?", "#N/A", "Entertix", "1.250", "7,2 sau 6?", "TOTAL", "Roticket", "—", "lipsește", "#VALUE!"];
  return (
    <div style={{ position: "absolute", left: 360, right: 360, top: 330, opacity: p, transform: `translateY(${(1 - p) * 80}px) rotate(${Math.sin(f / 3) * 0.6}deg)` }}>
      <div style={{ background: "#f4f4f4", borderRadius: 14, overflow: "hidden", boxShadow: "0 40px 100px rgba(0,0,0,.7)" }}>
        <div style={{ background: "#1d6f42", color: "#fff", padding: "12px 20px", fontSize: 24, fontWeight: 700 }}>decont_final_v7_ACUM_BUN.xlsx</div>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(4, 1fr)" }}>
          {cells.map((c, i) => (
            <div key={i} style={{ border: "1px solid #d0d0d0", padding: "16px 18px", fontSize: 30, color: c.startsWith("#") ? "#c0392b" : "#222", fontFamily: "Courier New, monospace", fontWeight: c.startsWith("#") ? 700 : 400, background: c.startsWith("#") && Math.floor(f / 6) % 2 ? "#fde2e0" : "transparent" }}>{c}</div>
          ))}
        </div>
      </div>
    </div>
  );
};

// 4 · dezvăluirea
export const Reveal: React.FC<S> = () => {
  const f = useCurrentFrame();
  const bar = interpolate(f, [16, 40], [0, 1], { ...clamp, easing: ease });
  return (
    <Bg>
      <AbsoluteFill style={{ alignItems: "center", justifyContent: "center", flexDirection: "column" }}>
        <Pop delay={4}><Logo size={260} bar={bar} /></Pop>
        <Rise delay={36}><div style={{ fontSize: 46, fontWeight: 500, marginTop: 70, textAlign: "center", maxWidth: 1300, lineHeight: 1.3 }}>Back-office-ul organizatorului, <span style={{ color: "#c4b6ff", fontWeight: 600 }}>peste toate platformele de ticketing.</span></div></Rise>
      </AbsoluteFill>
    </Bg>
  );
};

// pagini din aplicație: titlu mic în stânga sus
const Tag: React.FC<{ k: string; t: string }> = ({ k, t }) => (
  <div style={{ position: "absolute", left: 48, bottom: 150, display: "flex", flexDirection: "column", gap: 6, background: "rgba(14,10,18,.85)", padding: "14px 22px", borderRadius: 14, border: `1px solid ${C.l}` }}>
    <span style={{ fontSize: 16, letterSpacing: "0.18em", color: C.accent, fontWeight: 700, textTransform: "uppercase" }}>{k}</span>
    <span style={{ fontFamily: DISP, fontWeight: 900, fontSize: 44, lineHeight: 1 }}>{t}</span>
  </div>
);
const at = (dur: number, x: number) => Math.round(dur * x);

// 5 · Tablou
export const Tablou: React.FC<S> = ({ dur }) => {
  const k = r.tablou;
  const under: Box = { x: 925, y: 490, w: 465, h: 62 };
  return (
    <Bg>
      <Shot src="tablou" keys={[{ at: 0, v: FULL }, { at: at(dur, 0.12), v: FULL }, { at: at(dur, 0.3), v: fit(k.kpis, 40) }, { at: at(dur, 0.55), v: fit(k.kpis, 40) }, { at: at(dur, 0.7), v: fit({ x: 880, y: 360, w: 540, h: 260 }, 30) }]}
        marks={[{ box: k.kpis, from: at(dur, 0.3), to: at(dur, 0.56), label: "3 platforme, o singură cifră" }, { box: under, from: at(dur, 0.74), label: "Vinzi prea ieftin: sold-out cu 45 de zile înainte", color: C.amb, side: "bottom" }]} />
      <Tag k="Tablou" t="Știi din timp dacă se umple sala" />
      <Meter note="toate platformele, o cifră" />
    </Bg>
  );
};

// 6 · Bani
export const Bani: React.FC<S> = ({ dur }) => {
  const k = r.bani;
  const eq = k.eq, free = k.free;
  const sw = at(dur, 0.68);
  return (
    <Bg>
      <Sequence durationInFrames={sw + 8}>
        <Shot src="bani" keys={[{ at: 0, v: FULL }, { at: at(dur, 0.1), v: fit(k.hero, 120) }, { at: at(dur, 0.32), v: fit(k.hero, 120) }, { at: at(dur, 0.42), v: fit(eq, 30) }]}
          marks={[{ box: k.hero, from: at(dur, 0.12), to: at(dur, 0.36), label: "Câți bani am acum?", side: "bottom" }, { box: free, from: at(dur, 0.46), label: "după taxe, costuri și artist", color: C.bad, side: "bottom" }]} />
      </Sequence>
      <Sequence from={sw}>
        <Shot src="bani-prog" keys={[{ at: 0, v: fit(r["bani-prog"].chart, 30) }]}
          marks={[{ box: { x: 840, y: 110, w: 170, h: 230 }, from: 14, label: "−78.197 lei · săptămâna de 1 mar", color: C.bad }]} dim={false} />
      </Sequence>
      <Tag k="Bani" t="Vânzarea nu înseamnă bani în cont" />
      <Meter on={["cont"]} note="237.243 lei în cont azi" />
    </Bg>
  );
};

// 7 · Decont
export const Decont: React.FC<S> = ({ dur }) => {
  const kpi = r.decont.kpi;
  const mail = r.decont.mail;
  return (
    <Bg>
      <Shot src="decont" keys={[{ at: 0, v: FULL }, { at: at(dur, 0.12), v: fit(kpi, 110) }, { at: at(dur, 0.45), v: fit(kpi, 110) }, { at: at(dur, 0.6), v: fit(mail, 40) }]}
        marks={[{ box: kpi, from: at(dur, 0.15), to: at(dur, 0.48), label: "reținut peste contract", color: C.bad, side: "bottom" }, { box: mail, from: at(dur, 0.64), label: "Emailul de recuperare, gata scris" }]} />
      <Tag k="Decont" t="Comisionul, verificat la fiecare plată" />
      <Meter on={["comision"]} note="comision: 6% în contract, 7,2% reținut" />
    </Bg>
  );
};

// 8 · broker
export const Broker: React.FC<S> = ({ dur }) => {
  const k = r.broker;
  const row = k.row1;
  return (
    <Bg>
      <Shot src="broker" keys={[{ at: 0, v: FULL }, { at: at(dur, 0.15), v: fit({ x: k.rec.x, y: k.rec.y, w: k.rec.w, h: k.table.y + k.table.h - k.rec.y }, 30) }]}
        marks={[{ box: row, from: at(dur, 0.2), to: at(dur, 0.66), label: "3,9% comision · banii la 45 de zile · 8 clauze riscante", color: C.bad, side: "bottom" }, { box: k.rec, from: at(dur, 0.7), label: "Recomandat: costul real, nu procentul", color: C.ok, side: "bottom" }]} />
      <Tag k="Canale · broker" t="Ofertele, comparate pe costul real" />
      <Meter on={["comision", "platforma"]} note="cât costă de fapt o platformă" />
    </Bg>
  );
};

// 9 · Declarații și legea
export const Lege: React.FC<S> = ({ dur }) => {
  const sw = at(dur, 0.5);
  const hero = r.lege.hero;
  return (
    <Bg>
      <Sequence durationInFrames={sw + 8}>
        <Shot src="declaratii" keys={[{ at: 0, v: FULL }, { at: sw, v: { x: 0, y: 0, w: 1300 } }]} />
      </Sequence>
      <Sequence from={sw}>
        <Shot src="lege" keys={[{ at: 0, v: FULL }, { at: at(dur, 0.2), v: fit(hero, 140) }]} marks={[{ box: hero, from: at(dur, 0.22), label: "dacă trece PL-x 607/2026", color: C.ok, side: "bottom" }]} />
      </Sequence>
      <Tag k="Declarații" t="Calculate, cu legea lângă cifră" />
      <Meter on={["taxe"]} />
    </Bg>
  );
};

// 9b · sursele: citatul din lege lângă sumă
export const Surse: React.FC<S> = ({ dur }) => {
  const k = r.surse;
  return (
    <Bg>
      <Shot src="surse" keys={[{ at: 0, v: FULL }, { at: at(dur, 0.2), v: fit(k.item, 60) }]}
        marks={[{ box: k.prov, from: at(dur, 0.42), label: "citatul exact, din textul oficial", color: C.ok, side: "top" }]} />
      <Tag k="Surse verificate" t="Nicio cifră fără lege lângă ea" />
      <Meter on={["taxe"]} note="fiecare leu de taxă, cu sursa lui" />
    </Bg>
  );
};

// 10 · centralizatorul
export const Central: React.FC<S> = ({ dur }) => {
  const sw = at(dur, 0.55);
  const k = r.platforme;
  return (
    <Bg>
      <Sequence durationInFrames={sw + 8}>
        <Shot src="platforme" keys={[{ at: 0, v: FULL }, { at: at(dur, 0.2), v: fit(k.table, 20) }]} marks={[{ box: k.table, from: at(dur, 0.24), label: "comision real · zile de ținut banii · întârzieri", side: "top" }]} dim={false} />
      </Sequence>
      <Sequence from={sw}>
        <Shot src="azi" keys={[{ at: 0, v: fit(r.azi.panel, 30) }]} marks={[{ box: r.azi.panel, from: 12, label: "De făcut azi, pe toate evenimentele" }]} dim={false} />
      </Sequence>
      <Tag k="Platforme · De făcut azi" t="Ce nu-ți arată nicio platformă" />
      <Meter note="toate platformele, toate evenimentele" />
    </Bg>
  );
};

// 10b · impactul: tu faci evenimentul, HubStage face restul
const YOU = ["artistul", "scena", "publicul"];
const HUB = ["banii, pe toate platformele", "taxele și declarațiile", "decontul cu platformele", "artiștii străini și avizele", "rapoartele pentru parteneri"];
export const Impact: React.FC<S> = ({ dur }) => {
  const f = useCurrentFrame();
  const end = at(dur, 0.66);
  const q = interpolate(f, [end, end + 18], [0, 1], { ...clamp, easing: ease });
  return (
    <Bg>
      <AbsoluteFill style={{ padding: "130px 140px", flexDirection: "row", gap: 60, alignItems: "flex-start", opacity: 1 - q * 0.85, transform: `translateY(${-q * 40}px)` }}>
        <div style={{ flex: 1 }}>
          <Kicker>Tu</Kicker>
          {YOU.map((x, i) => <Rise key={x} delay={8 + i * 8}><div style={{ fontFamily: DISP, fontWeight: 900, fontSize: 104, lineHeight: 1.05 }}>{x}</div></Rise>)}
        </div>
        <div style={{ width: 3, alignSelf: "stretch", background: C.l }} />
        <div style={{ flex: 1.4 }}>
          <Kicker>HubStage</Kicker>
          {HUB.map((x, i) => (
            <Rise key={x} delay={at(dur, 0.3) + i * 9}>
              <div style={{ display: "flex", alignItems: "center", gap: 22, fontSize: 46, fontWeight: 600, padding: "14px 0", borderBottom: `1px solid ${C.l}` }}>
                <span style={{ width: 40, height: 40, borderRadius: 20, background: C.accent, display: "grid", placeItems: "center", fontSize: 26, color: "#fff", flex: "none" }}>✓</span>{x}
              </div>
            </Rise>
          ))}
        </div>
      </AbsoluteFill>
      <AbsoluteFill style={{ alignItems: "center", justifyContent: "center", flexDirection: "column", opacity: q, transform: `translateY(${(1 - q) * 30}px)` }}>
        <div style={{ fontFamily: DISP, fontWeight: 900, fontSize: 110, textAlign: "center", lineHeight: 1 }}>Un organizator mic,</div>
        <div style={{ fontFamily: DISP, fontWeight: 900, fontSize: 110, textAlign: "center", lineHeight: 1.05, color: C.accent }}>același back-office ca un festival mare.</div>
      </AbsoluteFill>
    </Bg>
  );
};

// 11 · biletul se recompune + final
export const Finale: React.FC<S> = ({ dur }) => {
  const f = useCurrentFrame();
  const out = interpolate(f, [dur - 150, dur - 120], [1, 0], clamp);
  const end = interpolate(f, [dur - 120, dur - 95], [0, 1], { ...clamp, easing: ease });
  return (
    <Bg>
      <AbsoluteFill style={{ alignItems: "center", justifyContent: "center", flexDirection: "column", opacity: out }}>
        <Ticket scale={0.8} />
        <div style={{ display: "flex", width: 1500, height: 84, gap: 6, marginTop: 50 }}>
          {PARTS.map((p, i) => {
            const q = interpolate(f, [16 + i * 14, 34 + i * 14], [0, 1], { ...clamp, easing: ease });
            return (
              <div key={p.id} style={{ flex: p.lei, opacity: q, transform: `translateY(${(1 - q) * 30}px)` }}>
                {i % 2 ? <div style={{ height: 56 }} /> : null}
                <div style={{ height: 22, borderRadius: 8, background: p.color, marginTop: i % 2 ? -56 : 0 }} />
                <div style={{ marginTop: i % 2 ? 44 : 10, fontSize: 28, fontWeight: 700, whiteSpace: "nowrap" }}><span style={{ fontFamily: DISP, fontSize: 40, fontWeight: 900, color: p.color }}>{p.lei}</span> lei {p.label}</div>
              </div>
            );
          })}
        </div>
        <Rise delay={80}><div style={{ fontFamily: DISP, fontWeight: 900, fontSize: 84, marginTop: 70 }}>Acum știi unde e fiecare leu.</div></Rise>
        <div style={{ fontSize: 18, color: C.d, marginTop: 14 }}>împărțire ilustrativă, după un eveniment demo</div>
      </AbsoluteFill>
      <AbsoluteFill style={{ alignItems: "center", justifyContent: "center", flexDirection: "column", opacity: end }}>
        <Logo size={200} />
        <div style={{ fontFamily: DISP, fontWeight: 900, fontSize: 80, marginTop: 60 }}>Vânzarea nu înseamnă <span style={{ color: C.accent }}>bani în cont.</span></div>
        <div style={{ fontSize: 34, color: C.m, marginTop: 40, fontFamily: BODY }}>hubstage.dinedroid.com · HACKSTAGE 2026 · Live &amp; Festivals</div>
      </AbsoluteFill>
    </Bg>
  );
};
