import { readFileSync } from "node:fs";
import path from "node:path";
import { listEvents, type EventRow } from "../events.ts";
import { categoryTotals, computeDeclarations, type Scenario } from "./declaratii.ts";
import { declarationRules, resolveRule, today } from "../legal/rules.ts";
import type { TaxValue } from "./taxe.ts";
import { t } from "../../i18n.ts";

// Simulatorul de legislație: aceleași declarații, calculate o dată cu regulile de azi și o dată cu valorile unui
// scenariu (lege în dezbatere, ipoteză sau scenariul organizatorului). Diferența, pe eveniment și pe toate evenimentele.

export type ScenarioDef = {
  id: string; titlu: string; scurt: string; stare: string; tip: "proiect" | "ipoteza" | "propriu";
  overrides: Scenario["overrides"]; surse: { titlu: string; url: string }[];
};

let cache: ScenarioDef[] | null = null;
export function scenarios(): ScenarioDef[] {
  if (!cache) cache = (JSON.parse(readFileSync(path.join(process.cwd(), "data/legal/scenarii.json"), "utf8")) as { scenarii: ScenarioDef[] }).scenarii;
  // Titlul și descrierile au și varianta în engleză (titlu_en, scurt_en, stare_en), aleasă după limba utilizatorului.
  return cache.map((x) => { const en = x as ScenarioDef & { titlu_en?: string; scurt_en?: string; stare_en?: string }; return { ...x, titlu: t(x.titlu, en.titlu_en ?? x.titlu), scurt: t(x.scurt, en.scurt_en ?? x.scurt), stare: t(x.stare, en.stare_en ?? x.stare) }; });
}

/** Regulile de cotă pe care organizatorul le poate modifica în scenariul propriu: cele care se aplică evenimentului. */
export function editableRules(kind: string | null): { ruleId: string; label: string; value: TaxValue }[] {
  const out: { ruleId: string; label: string; value: TaxValue }[] = [];
  const vat = resolveRule<TaxValue>("tva.bilete.cota");
  if (vat.ok) out.push({ ruleId: "tva.bilete.cota", label: t("TVA", "VAT"), value: vat.value });
  for (const d of declarationRules()) {
    const r = resolveRule<TaxValue>(d.ruleId);
    if (!r.ok || (r.from.appliesTo.length && kind && !r.from.appliesTo.includes(kind))) continue;
    if (r.value.trepte) continue; // treptele (UCMR-ADA) nu se editează dintr-un câmp
    if (!out.some((x) => x.ruleId === d.ruleId)) out.push({ ruleId: d.ruleId, label: d.label, value: r.value });
  }
  return out;
}

export type Delta = {
  lines: { id: string; label: string; now: number | null; then: number | null; formulaThen: string | null }[];
  now: number; then: number; saved: number; gross: number; tickets: number; affected: boolean;
  /** Declarații care nu se pot compara încă (în pregătire în una din variante). */
  pending: number;
  categories: { name: string; tickets: number; gross: number; pass: boolean }[];
};

export function compare(e: EventRow, s: Scenario, passes?: string[], on = today()): Delta {
  const a = computeDeclarations(e.id, on);
  const b = computeDeclarations(e.id, on, s, passes);
  const lines = a.lines.map((l) => {
    const m = b.lines.find((x) => x.id === l.id);
    return { id: l.id, label: l.label, now: l.ok ? l.amount : null, then: m?.ok ? m.amount : null, formulaThen: m?.ok ? m.formula : null };
  });
  // Comparăm doar declarațiile care se pot calcula în ambele variante; restul rămân „în pregătire”, nu „diferență”.
  const both = lines.filter((l) => l.now != null && l.then != null);
  const now = both.reduce((x, l) => x + l.now!, 0), then = both.reduce((x, l) => x + l.then!, 0);
  return {
    lines, now, then, saved: Math.round((now - then) * 100) / 100, gross: a.totals.gross, tickets: a.totals.tickets,
    affected: Math.abs(now - then) > 0.5, categories: categoryTotals(e.id, passes), pending: lines.length - both.length,
  };
}

/** Pe toate evenimentele organizatorului: cât s-ar economisi cu scenariul. */
export function portfolio(s: Scenario, ownerId: number | null, on = today()) {
  const rows = listEvents(ownerId).map((e) => ({ e, d: compare(e, s, undefined, on) })).filter((x) => x.d.gross > 0);
  return {
    rows,
    saved: rows.reduce((a, x) => a + x.d.saved, 0),
    gross: rows.reduce((a, x) => a + x.d.gross, 0),
    tickets: rows.reduce((a, x) => a + x.d.tickets, 0),
  };
}

/** Scenariul propriu din parametrii URL: o=<ruleId>:<procent>|<ruleId>:f<lei>. Partajabil prin link. */
export function parseOwn(q: string | undefined): Scenario["overrides"] {
  const out: Scenario["overrides"] = {};
  for (const part of (q ?? "").split("|").filter(Boolean)) {
    const [id, raw] = part.split(":");
    if (!id || raw == null) continue;
    const fixed = raw.startsWith("f");
    const n = Number(raw.replace(/^f/, "").replace(",", "."));
    if (!Number.isFinite(n) || n < 0 || n > 100) continue;
    out[id] = fixed ? { lei_per_bilet: n } : { procent: n, ...(id === "tva.bilete.cota" ? {} : sameShape(id)) };
  }
  return out;
}
// Păstrăm forma regulii de azi (baza, „se adaugă la preț”), schimbăm doar procentul.
function sameShape(id: string): TaxValue {
  const r = resolveRule<TaxValue>(id);
  if (!r.ok) return {};
  const { procent: _p, procent_max: _m, lei_per_bilet: _l, ...rest } = r.value;
  return rest;
}
