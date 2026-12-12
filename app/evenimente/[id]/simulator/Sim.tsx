"use client";

import { useState } from "react";

export type Rates = {
  vat: number | null;
  // mode: cum se aplică cota (src/server/calc/taxe.ts): fara_tva | pret | adaugat (inclus în preț) | fix (lei/bilet)
  rates: { id: string; label: string; pct: number | null; perTicket: number | null; mode: string | null }[];
};

function taxOf(r: Rates["rates"][number], price: number, base: number): number {
  if (r.mode === "fix") return r.perTicket ?? 0;
  const p = r.pct ?? 0;
  if (r.mode === "adaugat") return (price * p) / (100 + p);
  if (r.mode === "pret") return (price * p) / 100;
  return (base * p) / 100;
}

const fmt = (n: number) => Math.round(n).toLocaleString("ro-RO");
const dec2 = (n: number) => n.toFixed(2).replace(".", ",");

/**
 * Pragul de rentabilitate. Cotele vin de pe server, din regulile verificate (ticketRates). Dacă lipsește vreuna,
 * nu calculăm „net după taxe”: arătăm pragul doar înainte de taxe, marcat ca atare, plus ce lipsește.
 */
export function Sim({ rates, defaults, gaps, currency = "RON", ronPerUnit = 1 }: {
  rates: Rates; defaults: { price: number; capacity: number; commission: number }; gaps: string[];
  /** Moneda evenimentului și câți lei face o unitate (cursul BNR de azi), ca intervalele glisoarelor să aibă sens. */
  currency?: string; ronPerUnit?: number;
}) {
  // Intervalele sunt gândite în lei; în altă monedă le scalăm cu cursul și le rotunjim la valori „rotunde”.
  const nice = (n: number) => { const p = 10 ** Math.max(0, Math.floor(Math.log10(Math.max(1, n))) - 1); return Math.max(1, Math.round(n / p) * p); };
  const sc = (lei: number) => (currency === "RON" ? lei : nice(lei / ronPerUnit));
  const u = currency === "RON" ? "lei" : currency;
  const [v, setV] = useState({ art: sc(240000), sala: sc(110000), mkt: sc(45000), pret: defaults.price, cap: defaults.capacity, com: defaults.commission });
  const set = (k: keyof typeof v) => (e: React.ChangeEvent<HTMLInputElement>) => setV({ ...v, [k]: Number(e.target.value) });

  const known = gaps.length === 0 && rates.vat != null;
  const base = known ? v.pret / (1 + (rates.vat as number) / 100) : v.pret;
  const taxes = known ? v.pret - base + rates.rates.reduce((a, r) => a + taxOf(r, v.pret, base), 0) : 0;
  const net = v.pret - taxes - (v.pret * v.com) / 100;
  const fixed = v.art + v.sala + v.mkt;
  const be = net > 0 ? Math.ceil(fixed / net) : Infinity;
  const p = be / v.cap;
  const prof = v.cap * net - fixed;

  const W = 800, H = 230;
  const minP = -fixed, maxP = Math.max(v.cap * net - fixed, fixed * 0.2);
  const y = (val: number) => H - 10 - ((val - minP) / (maxP - minP)) * (H - 20);
  const x = (n: number) => (n / v.cap) * W;
  const y0 = y(0), bx = Math.min(x(be), W);
  const tiers: [string, string, number, number][] = [["Early bird", "primele 15%", 0.8, 0.15], ["Normal", "următoarele 60%", 1, 0.6], ["Ultima săptămână", "restul de 25%", 1.2, 0.25]];

  const field = ({ id, label, val, min, max, step, k }: { id: string; label: string; val: string; min: number; max: number; step: number; k: keyof typeof v }) => (
    <div className="f"><label htmlFor={id}>{label} <b>{val}</b></label><input id={id} type="range" min={min} max={max} step={step} value={v[k]} onChange={set(k)} /></div>
  );

  return (
    <div className="simgrid">
      <aside className="ctrl">
        <h2>Costurile tale</h2>
        <p className="s">Mută sliderele. Restul se recalculează.</p>
        {field({ id: "art", label: "Onorariu artist", val: `${fmt(v.art)} ${u}`, min: 0, max: sc(600000), step: sc(10000), k: "art" })}
        {field({ id: "sala", label: "Sală și producție", val: `${fmt(v.sala)} ${u}`, min: 0, max: sc(300000), step: sc(5000), k: "sala" })}
        {field({ id: "mkt", label: "Marketing", val: `${fmt(v.mkt)} ${u}`, min: 0, max: sc(120000), step: sc(5000), k: "mkt" })}
        {field({ id: "pret", label: "Preț mediu bilet", val: `${v.pret} ${u}`, min: sc(20), max: sc(800), step: currency === "RON" ? 10 : 1, k: "pret" })}
        {field({ id: "cap", label: "Capacitate", val: `${fmt(v.cap)} locuri`, min: 100, max: 20000, step: 100, k: "cap" })}
        {field({ id: "com", label: "Comision mediu platforme", val: `${String(v.com).replace(".", ",")}%`, min: 0, max: 15, step: 0.5, k: "com" })}
      </aside>

      <section className="main">
        <div className="hero">
          <h1>{Number.isFinite(be) ? fmt(be) : "—"}<small>{known ? "bilete ca să ieși pe zero" : "bilete ca să acoperi costurile, înainte de taxe"}</small></h1>
          <div className="side">
            <div className="meter"><i style={{ width: `${Math.min(p, 1) * 100}%` }} /><b style={{ left: `${Math.min(p, 1) * 100}%` }} /></div>
            <div className="kv"><span>Pragul de rentabilitate</span><b>{Number.isFinite(p) ? `${Math.round(p * 100)}% din sală` : "—"}</b></div>
            <div className="kv"><span>{known ? "Din fiecare bilet rămân la tine" : "Din fiecare bilet, după comision"}</span><b>{dec2(net)} {u} din {v.pret}</b></div>
            <div className="kv"><span>{known ? "Profit dacă vinzi tot" : "Rezultat înainte de taxe, sală plină"}</span><b style={{ color: prof < 0 ? "var(--pink)" : "var(--ok)" }}>{prof < 0 ? "−" : "+"}{fmt(Math.abs(prof))} {u}</b></div>
          </div>
        </div>

        <div className="chart">
          <h3>{known ? "Profit în funcție de bilete vândute" : "Rezultat înainte de taxe, în funcție de bilete vândute"}</h3>
          <p>Linia de zero e pragul. Zona colorată e pierdere, cea albastră e câștig.</p>
          <svg viewBox="0 0 800 230" preserveAspectRatio="none" role="img" aria-label="Grafic prag de rentabilitate">
            <defs><linearGradient id="g" x1="0" x2="1"><stop offset="0" stopColor="#7CC8FF" stopOpacity=".1" /><stop offset="1" stopColor="#7CC8FF" stopOpacity=".45" /></linearGradient></defs>
            <polygon points={`0,${y0} 0,${y(-fixed)} ${bx},${y0}`} style={{ fill: "var(--accent)" }} opacity=".28" />
            {be < v.cap ? <polygon points={`${bx},${y0} ${W},${y(v.cap * net - fixed)} ${W},${y0}`} fill="url(#g)" /> : null}
            <line x1="0" x2={W} y1={y0} y2={y0} stroke="#635A6C" strokeDasharray="4 5" />
            <line x1="0" y1={y(-fixed)} x2={W} y2={y(v.cap * net - fixed)} stroke="#F3EEF5" strokeWidth="2.5" />
            {be < v.cap ? <circle cx={bx} cy={y0} r="7" fill="#120E16" style={{ stroke: "var(--accent)" }} strokeWidth="3" /> : null}
          </svg>
        </div>

        <div className="tiers">
          <h3>Trepte de preț propuse</h3>
          <p>Planificate din timp, ca să ceri seriile de bilete o singură dată.</p>
          <div className="stubs">
            {tiers.map((t, i) => (
              <div key={t[0]} className={`stub${i === 1 ? " hot" : ""}`}>
                <div className="a"><span>{t[0]}</span><b>{currency === "RON" ? Math.round((v.pret * t[2]) / 10) * 10 : Math.round(v.pret * t[2])} {u}</b><em>{fmt(v.cap * t[3])} bilete · {t[1]}</em></div>
                <div className="b">SERIA {"ABC"[i]}</div>
              </div>
            ))}
          </div>
          <div className="fisc">Rezultat: <b>3 serii de bilete</b>, planificate o dată.</div>
        </div>
      </section>
    </div>
  );
}
