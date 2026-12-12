import { appliesTo, type Provenance } from "../legal/rules.ts";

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

export type TaxValue = { procent?: number; procent_max?: number; baza?: string; se_adauga_la_pret?: boolean; lei_per_bilet?: number };
export type TaxInput = { gross: number; tickets: number; vatBase: number | null; eventKind?: string };
export type TaxResult =
  | { ok: true; amount: number; formula: string; pct: number | null; applies: boolean }
  | { ok: false; gap: string };

const round2 = (n: number) => Math.round(n * 100) / 100;
const fmt = (n: number) => n.toLocaleString("ro-RO", { maximumFractionDigits: 2 });

export function computeTax(v: TaxValue, from: Pick<Provenance, "appliesTo">, x: TaxInput): TaxResult {
  if (!appliesTo(from, x.eventKind)) {
    return { ok: true, amount: 0, pct: v.procent ?? null, applies: false, formula: `nu se aplică (${x.eventKind ?? "tip necunoscut"}); legea o prevede pentru: ${from.appliesTo.join(", ")}` };
  }
  if (v.lei_per_bilet != null) {
    return { ok: true, amount: round2(x.tickets * v.lei_per_bilet), pct: null, applies: true, formula: `${fmt(x.tickets)} bilete × ${fmt(v.lei_per_bilet)} lei` };
  }
  if (v.procent == null) {
    return { ok: false, gap: v.procent_max != null ? "legea dă doar cota maximă; cota efectivă e a consiliului local, care nu e încă sursă verificată" : "regula nu are cotă" };
  }
  const p = v.procent;
  if (v.se_adauga_la_pret) {
    return { ok: true, amount: round2((x.gross * p) / (100 + p)), pct: p, applies: true, formula: `${fmt(x.gross)} × ${fmt(p)}/${fmt(100 + p)} (adăugat peste preț, deci inclus în încasări)` };
  }
  if (v.baza === "pret_bilet") {
    return { ok: true, amount: round2((x.gross * p) / 100), pct: p, applies: true, formula: `${fmt(x.gross)} × ${fmt(p)}%` };
  }
  if (x.vatBase == null) return { ok: false, gap: "baza fără TVA lipsește (regula TVA nu e verificată)" };
  return { ok: true, amount: round2((x.vatBase * p) / 100), pct: p, applies: true, formula: `${fmt(x.vatBase)} (fără TVA) × ${fmt(p)}%` };
}
