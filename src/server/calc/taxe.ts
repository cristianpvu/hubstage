import { appliesTo, type Provenance } from "../legal/rules.ts";
import { locale, t as tr } from "../../i18n.ts";

const KIND_EN: Record<string, string> = { concert: "concert", festival: "festival", teatru: "theatre", film: "film", conferinta: "conference", sport: "sports" };
const kindTxt = (k: string) => tr(k, KIND_EN[k] ?? k);

// Cum se calculează o taxă dintr-o regulă verificată. Un singur loc, folosit de Declarații, Chitanță și Simulator,
// ca aceeași regulă să dea aceeași sumă peste tot. Forma valorii vine din citat (verificarea automată o extrage):
//
//   { procent: 5, se_adauga_la_pret: true }          timbru „care se adaugă acestui preț”: e inclus în prețul plătit,
//                                                     deci din încasări = brut × p / (100 + p)
//   { procent: 7, baza: "incasari_fara_tva" }        cotă din încasările fără TVA = bază × p / 100
//   { procent: 2, baza: "pret_bilet" }               cotă din prețul biletului (încasări cu tot cu TVA) = brut × p / 100
//   { lei_per_bilet: 1 }                             sumă fixă pe bilet
//
// Domeniul de aplicare (ex. Crucea Roșie: doar evenimente sportive) vine tot din regulă: o taxă care nu se aplică
// tipului de eveniment dă 0, cu motivul și citatul.

export type Tier = { pana_la: number | null; procent: number };
export type TaxValue = {
  procent?: number; procent_max?: number; baza?: string; se_adauga_la_pret?: boolean; lei_per_bilet?: number;
  // Sumă fixă diferită pentru abonamente și plafonată la un procent din prețul fiecărui bilet (forma din PL-x 607/2026).
  lei_per_abonament?: number; plafon_procent?: number;
  // Cote pe trepte (ex. metodologia UCMR-ADA): „pe_transe” = fiecare tranșă cu cota ei (ca la impozitul progresiv);
  // „pe_total” = cota treptei în care cade întreaga bază.
  trepte?: Tier[]; mod_trepte?: "pe_transe" | "pe_total";
};

/** Suma pe trepte, pe baza dată. Exportată pentru teste. */
export function tieredAmount(base: number, tiers: Tier[], mode: "pe_transe" | "pe_total"): { amount: number; formula: string } {
  const sorted = [...tiers].sort((a, b) => (a.pana_la ?? Infinity) - (b.pana_la ?? Infinity));
  if (mode === "pe_total") {
    const t = sorted.find((x) => x.pana_la == null || base <= x.pana_la) ?? sorted[sorted.length - 1];
    return { amount: round2((base * t.procent) / 100), formula: `${fmt(base)} × ${fmt(t.procent)}% (${t.pana_la == null ? tr("treapta peste ultima limită", "band above the last limit") : tr(`treapta până la ${fmt(t.pana_la)}`, `band up to ${fmt(t.pana_la)}`)})` };
  }
  let prev = 0, amount = 0;
  const parts: string[] = [];
  for (const t of sorted) {
    const top = t.pana_la == null ? base : Math.min(base, t.pana_la);
    if (top > prev) { amount += ((top - prev) * t.procent) / 100; parts.push(`${fmt(top - prev)} × ${fmt(t.procent)}%`); }
    prev = t.pana_la ?? Infinity;
    if (base <= prev) break;
  }
  return { amount: round2(amount), formula: parts.join(" + ") };
}
export type TaxInput = {
  gross: number; tickets: number; vatBase: number | null; eventKind?: string;
  /** Vânzările pe categorii (în lei), pentru sumele fixe care depind de tipul biletului sau sunt plafonate la preț. */
  categories?: { name: string; tickets: number; gross: number; pass: boolean }[];
};
export type TaxResult =
  | { ok: true; amount: number; formula: string; pct: number | null; applies: boolean; bound?: boolean }
  | { ok: false; gap: string };

function round2(n: number) { return Math.round(n * 100) / 100; }
function fmt(n: number) { return n.toLocaleString(locale(), { maximumFractionDigits: 2 }); }
const NO_VAT_BASE = () => tr("baza fără TVA lipsește (regula TVA nu e verificată)", "the base without VAT is missing (the VAT rule isn't verified)");

export function computeTax(v: TaxValue, from: Pick<Provenance, "appliesTo">, x: TaxInput): TaxResult {
  if (!appliesTo(from, x.eventKind)) {
    return { ok: true, amount: 0, pct: v.procent ?? null, applies: false, formula: tr(`nu se aplică (${x.eventKind ? kindTxt(x.eventKind) : "tip necunoscut"}); legea o prevede pentru: ${from.appliesTo.join(", ")}`, `not applicable (${x.eventKind ? kindTxt(x.eventKind) : "unknown type"}); the law sets it for: ${from.appliesTo.map(kindTxt).join(", ")}`) };
  }
  if (v.lei_per_bilet != null && x.categories?.length && (v.lei_per_abonament != null || v.plafon_procent != null)) {
    let amount = 0;
    const parts: string[] = [];
    for (const c of x.categories) {
      if (!c.tickets) continue;
      const price = c.gross / c.tickets;
      const fixed = c.pass && v.lei_per_abonament != null ? v.lei_per_abonament : v.lei_per_bilet;
      const per = v.plafon_procent != null ? Math.min(fixed, (price * v.plafon_procent) / 100) : fixed;
      amount += c.tickets * per;
      parts.push(`${c.name}: ${fmt(c.tickets)} × ${fmt(round2(per))} ${tr("lei", "RON")}${per < fixed ? tr(` (plafonat la ${fmt(v.plafon_procent!)}% din ${fmt(round2(price))})`, ` (capped at ${fmt(v.plafon_procent!)}% of ${fmt(round2(price))})`) : ""}`);
    }
    return { ok: true, amount: round2(amount), pct: null, applies: true, formula: parts.join(" + ") };
  }
  if (v.lei_per_bilet != null) {
    return { ok: true, amount: round2(x.tickets * v.lei_per_bilet), pct: null, applies: true, formula: tr(`${fmt(x.tickets)} bilete × ${fmt(v.lei_per_bilet)} lei`, `${fmt(x.tickets)} tickets × ${fmt(v.lei_per_bilet)} RON`) };
  }
  if (v.trepte?.length) {
    const base = v.baza === "pret_bilet" ? x.gross : x.vatBase;
    if (base == null) return { ok: false, gap: NO_VAT_BASE() };
    if (!v.mod_trepte) return { ok: false, gap: tr("regula are trepte, dar nu spune dacă se aplică pe tranșe sau pe total", "the rule has tiers but doesn't say whether they apply per band or on the total") };
    const ta = tieredAmount(base, v.trepte, v.mod_trepte);
    return { ok: true, amount: ta.amount, pct: null, applies: true, formula: `${ta.formula}${v.baza === "pret_bilet" ? "" : tr(" (din încasări fără TVA)", " (of revenue without VAT)")}` };
  }
  if (v.procent == null && v.procent_max != null) {
    // Legea dă doar plafonul (ex. impozitul pe spectacole: „până la 2%”, cota exactă o hotărăște consiliul local).
    // Nu inventăm cota: dăm plafonul legal, verificat, marcat ca atare. Când avem hotărârea locală, regula ei îl înlocuiește.
    const base = v.baza === "pret_bilet" ? x.gross : x.vatBase;
    if (base == null) return { ok: false, gap: NO_VAT_BASE() };
    const p = v.procent_max;
    return { ok: true, amount: round2((base * p) / 100), pct: p, applies: true, bound: true, formula: tr(`cel mult ${fmt(base)} × ${fmt(p)}% (cota maximă din lege; cota exactă e stabilită de consiliul local)`, `at most ${fmt(base)} × ${fmt(p)}% (the legal maximum; the exact rate is set by the local council)`) };
  }
  if (v.procent == null) return { ok: false, gap: tr("regula nu are cotă", "the rule has no rate") };
  const p = v.procent;
  if (v.se_adauga_la_pret) {
    return { ok: true, amount: round2((x.gross * p) / (100 + p)), pct: p, applies: true, formula: `${fmt(x.gross)} × ${fmt(p)}/${fmt(100 + p)}${tr(" (adăugat peste preț, deci inclus în încasări)", " (added on top of the price, so included in revenue)")}` };
  }
  if (v.baza === "pret_bilet") {
    return { ok: true, amount: round2((x.gross * p) / 100), pct: p, applies: true, formula: `${fmt(x.gross)} × ${fmt(p)}%` };
  }
  if (x.vatBase == null) return { ok: false, gap: NO_VAT_BASE() };
  return { ok: true, amount: round2((x.vatBase * p) / 100), pct: p, applies: true, formula: `${fmt(x.vatBase)} ${tr("(fără TVA)", "(excl. VAT)")} × ${fmt(p)}%` };
}
