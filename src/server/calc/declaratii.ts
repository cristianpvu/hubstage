import { getDb } from "../db.ts";
import { appliesTo, declarationRules, resolveRule as resolveRuleBase, today, type Provenance } from "../legal/rules.ts";
import { computeTax, type TaxValue } from "./taxe.ts";
import { rateOn, type Rate } from "../fx.ts";
import { addTo, BASE, type Money } from "../../money.ts";
import { t } from "../../i18n.ts";
import { num1 } from "../../components/format.ts";

// Calculul declarațiilor pentru un eveniment, din vânzările confirmate de pe toate platformele.
// Determinist: aceleași vânzări și aceleași reguli verificate dau aceeași sumă. Fiecare sumă vine cu proveniența
// regulii (act, articol, citat, cine a verificat). O declarație a cărei regulă nu e verificată nu primește o sumă
// „estimativă”: apare cu golul și motivul, ca organizatorul să știe exact ce lipsește.

/** Totalurile unei platforme în lei (cum se declară); `by` păstrează sumele originale, pe monede. */
export type PlatformTotals = { platformId: string; name: string; color: string | null; tickets: number; gross: number; commission: number; by: Money };

/**
 * Cum ajung în lei vânzările în valută, pentru declarații. Ziua cursului e o regulă legală (curs.valutar.vanzari),
 * nu o alegere a codului: până nu e verificată, o vânzare în valută lasă declarațiile care depind de încasări ca goluri.
 * Valoarea regulii: { "zi": "ziua_vanzarii" } (cursul BNR din ziua vânzării) sau { "zi": "ziua_bancara_anterioara" }
 * (cursul publicat în ziua bancară dinaintea vânzării).
 */
export const FX_RULE = "curs.valutar.vanzari";
export type FxUse = { currencies: string[]; rates: Rate[]; from: Provenance | null } | null;

export type DeclarationLine =
  | { id: string; label: string; authority: string; ok: true; amount: number; formula: string; byPlatform: Record<string, number>; from: Provenance; /** Nu se aplică evenimentului (tip de eveniment, firmă neplătitoare de TVA). */ na?: boolean }
  | { id: string; label: string; authority: string; ok: false; gap: string; ruleId: string };

export type DeclarationsReport = {
  eventId: string;
  computedOn: string;
  /** În lei. Dacă o parte din vânzări e în valută și nu se poate converti, `fxGap` spune de ce și `gross` nu o include. */
  totals: { tickets: number; gross: number; commission: number; by: Money };
  platforms: PlatformTotals[];
  /** Conversia vânzărilor în valută: monedele, cursurile folosite și regula care dă ziua cursului. */
  fx: FxUse;
  fxGap: string | null;
  vatBase: { ok: true; value: number; from: Provenance | null } | { ok: false; gap: string };
  /** Pentru cine e calculat: firma proprietară (din ANAF) și tipul evenimentului. */
  profile: { firma: string | null; cui: string | null; formaJuridica: string | null; platitorTva: boolean | null; tipEveniment: string | null };
  lines: DeclarationLine[];
  dueTotal: number;      // suma declarațiilor calculabile
  /** Țara evenimentului. În afara României declarațiile românești nu se aplică (lista e goală); obligațiile țării sunt în Internațional. */
  country: string;
  gaps: number;          // câte declarații nu se pot calcula încă
};

const round2 = (n: number) => Math.round(n * 100) / 100;

const prevDay = (d: string) => new Date(Date.parse(d) - 86400000).toISOString().slice(0, 10);

/**
 * Vânzările confirmate pe platforme, în lei. Rândurile în lei se adună direct; cele în valută se convertesc cu ziua
 * de curs dată de regula curs.valutar.vanzari. Fără regulă verificată sau fără cursul zilei, rândurile în valută nu
 * intră în total, iar `fxGap` spune de ce.
 */
export function platformTotals(eventId: string, on: string = today()): { platforms: PlatformTotals[]; fx: FxUse; fxGap: string | null } {
  const rows = getDb()
    .prepare(
      `SELECT p.id platformId, p.name, p.color, l.currency, COALESCE(l.sold_on, substr(r.received_at, 1, 10)) day,
              SUM(l.tickets) tickets, SUM(l.gross) gross, SUM(COALESCE(l.commission, 0)) commission
       FROM platforms p
       JOIN sales_lines l ON l.platform_id = p.id
       JOIN sales_reports r ON r.id = l.report_id AND r.status = 'confirmat'
       WHERE l.event_id = ? GROUP BY p.id, l.currency, day`,
    )
    .all(eventId) as { platformId: string; name: string; color: string | null; currency: string; day: string; tickets: number; gross: number; commission: number }[];

  const foreign = [...new Set(rows.filter((r) => r.currency !== BASE).map((r) => r.currency))].sort();
  let fxGap: string | null = null;
  let fx: FxUse = null;
  let dayFor: ((d: string) => string) | null = null;
  if (foreign.length) {
    const rule = resolveRuleBase<{ zi?: string }>(FX_RULE, on);
    if (!rule.ok) fxGap = t(`vânzările în ${foreign.join(", ")} nu se pot trece în lei: regula cursului de schimb e ${rule.gap}`, `sales in ${foreign.join(", ")} can't be converted to RON: the exchange-rate rule is ${rule.gap}`);
    else if (rule.value.zi === "ziua_vanzarii") dayFor = (d) => d;
    else if (rule.value.zi === "ziua_bancara_anterioara") dayFor = prevDay;
    else fxGap = t("cursul de schimb e în pregătire", "the exchange rate is being prepared");
    fx = { currencies: foreign, rates: [], from: rule.ok ? rule.from : null };
  }

  const out = new Map<string, PlatformTotals>();
  for (const r of rows) {
    const p = out.get(r.platformId) ?? { platformId: r.platformId, name: r.name, color: r.color, tickets: 0, gross: 0, commission: 0, by: {} };
    p.tickets += r.tickets;
    addTo(p.by, r.currency, r.gross);
    if (r.currency === BASE) { p.gross += r.gross; p.commission += r.commission; }
    else if (dayFor && !fxGap) {
      const rate = rateOn(r.currency, dayFor(r.day));
      if (!rate.ok) fxGap = t(`vânzările în ${r.currency} nu se pot trece în lei: ${rate.gap}`, `sales in ${r.currency} can't be converted to RON: ${rate.gap}`);
      else {
        p.gross += r.gross * rate.ron;
        p.commission += r.commission * rate.ron;
        if (fx && !fx.rates.some((x) => x.currency === rate.currency && x.day === rate.day)) fx.rates.push({ currency: rate.currency, day: rate.day, ron: rate.ron });
      }
    }
    out.set(r.platformId, p);
  }
  const platforms = [...out.values()].map((p) => ({ ...p, gross: round2(p.gross), commission: round2(p.commission) })).sort((a, b) => b.gross - a.gross);
  return { platforms, fx, fxGap };
}

// Ce declarații se calculează vine din reguli (declarationRules): o taxă nouă, verificată, apare aici fără cod.

type Candidate = DeclarationLine & { applies?: boolean };
function pickPerDeclaration(all: Candidate[]): DeclarationLine[] {
  const out = new Map<string, Candidate>();
  for (const l of all) {
    const cur = out.get(l.id);
    const score = (c: Candidate) => (c.ok && c.applies ? 3 : !c.ok ? 2 : 1);
    if (!cur || score(l) > score(cur)) out.set(l.id, l);
  }
  return [...out.values()].map(({ applies: _a, ...l }) => l as DeclarationLine);
}

/**
 * Un scenariu (lege în dezbatere, ipoteză sau „ce-ar fi dacă” al organizatorului): valori care înlocuiesc, doar pentru
 * calcul, valoarea unor reguli. Proveniența rămâne a regulii de azi; scenariul nu atinge regulile verificate.
 */
export type Scenario = { overrides: Record<string, TaxValue & { procent?: number }> };

const PASS = /abonament|\bpass\b|\d+\s*zile|full\s*festival|weekend/i;
/** Vânzările în lei pe categorii, cu abonamentele recunoscute după nume (sau marcate explicit). */
export function categoryTotals(eventId: string, passes?: string[]): { name: string; tickets: number; gross: number; pass: boolean }[] {
  const rows = getDb().prepare(
    `SELECT COALESCE(l.category, 'fără categorie') name, SUM(l.tickets) tickets, SUM(l.gross) gross FROM sales_lines l
     JOIN sales_reports r ON r.id = l.report_id AND r.status = 'confirmat' WHERE l.event_id = ? AND l.currency = ? GROUP BY name`,
  ).all(eventId, BASE) as { name: string; tickets: number; gross: number }[];
  return rows.map((r) => ({ ...r, pass: passes ? passes.includes(r.name) : PASS.test(r.name) }));
}

export function computeDeclarations(eventId: string, on: string = today(), scenario?: Scenario, passes?: string[]): DeclarationsReport {
  const resolveRule = <T,>(id: string, day: string) => {
    const r = resolveRuleBase<T>(id, day);
    const o = scenario?.overrides[id];
    return o && r.ok ? { ...r, value: o as unknown as T } : r;
  };
  const categories = scenario ? categoryTotals(eventId, passes) : undefined;
  const { platforms, fx, fxGap } = platformTotals(eventId, on);
  const totals = platforms.reduce(
    (a, p) => { for (const [c, v] of Object.entries(p.by)) addTo(a.by, c, v); return { ...a, tickets: a.tickets + p.tickets, gross: round2(a.gross + p.gross), commission: round2(a.commission + p.commission) }; },
    { tickets: 0, gross: 0, commission: 0, by: {} as Money },
  );

  const vat = resolveRule<{ procent: number; inclus_in_pret?: boolean }>("tva.bilete.cota", on);
  const ev = getDb().prepare(
    `SELECT e.kind, e.country, o.denumire, o.cui, o.platitor_tva, json_extract(o.anaf_raw, '$.date_generale.forma_juridica') AS forma
     FROM events e LEFT JOIN organizations o ON o.user_id = e.owner_id WHERE e.id = ?`,
  ).get(eventId) as { kind: string; country: string | null; denumire: string | null; cui: string | null; platitor_tva: number | null; forma: string | null } | undefined;
  const profile = {
    firma: ev?.denumire ?? null, cui: ev?.cui ?? null, formaJuridica: ev?.forma || null,
    platitorTva: ev?.platitor_tva == null ? null : ev.platitor_tva === 1, tipEveniment: ev?.kind ?? null,
  };
  // Firma neînregistrată în scopuri de TVA (registrul ANAF) nu are TVA în preț: baza „fără TVA” e chiar încasarea.
  const noVat = profile.platitorTva === false;
  const share = (amount: number) =>
    Object.fromEntries(platforms.map((p) => [p.platformId, totals.gross ? round2((amount * p.gross) / totals.gross) : 0]));

  const vatBase = fxGap
    ? { ok: false as const, gap: fxGap }
    : noVat
    ? { ok: true as const, value: totals.gross, from: null }
    : vat.ok
      ? { ok: true as const, value: round2(totals.gross / (1 + vat.value.procent / 100)), from: vat.from }
      : { ok: false as const, gap: `${t("TVA", "VAT")}: ${vat.gap}` };

  const kind = ev?.kind;
  // O declarație poate avea câte o regulă pe tip de eveniment (ex. UCMR-ADA: spectacol / festival): păstrăm, pentru
  // fiecare declarație, regula care se aplică evenimentului; dacă niciuna nu se aplică, prima (care spune „nu se aplică”).
  const lines: DeclarationLine[] = pickPerDeclaration(declarationRules().map((s) => {
    const base = { id: s.declId, label: s.label, authority: s.authority };
    const r = resolveRule<TaxValue>(s.ruleId, on);
    if (!r.ok) return { ...base, ok: false, gap: r.gap, ruleId: s.ruleId };
    // O taxă pe încasări nu se poate calcula cât timp o parte din încasări (în valută) nu e în lei; una pe bilet, da.
    if (fxGap && r.value.lei_per_bilet == null && appliesTo(r.from, kind)) return { ...base, ok: false, gap: fxGap, ruleId: FX_RULE, applies: true };
    const tax = computeTax(r.value, r.from, { gross: totals.gross, tickets: totals.tickets, vatBase: vatBase.ok ? vatBase.value : null, eventKind: kind, categories });
    if (!tax.ok) return { ...base, ok: false, gap: tax.gap, ruleId: s.ruleId };
    return { ...base, ok: true, amount: tax.amount, formula: tax.formula, byPlatform: share(tax.amount), from: r.from, applies: tax.applies, na: !tax.applies };
  }));

  if (fxGap) {
    lines.push({ id: "tva", label: t("TVA", "VAT"), authority: t("ANAF, D300 prin contabil", "ANAF, D300 via your accountant"), ok: false, gap: fxGap, ruleId: FX_RULE });
  } else if (noVat && vat.ok) {
    lines.push({ id: "tva", label: t("TVA", "VAT"), authority: t("ANAF, D300 prin contabil", "ANAF, D300 via your accountant"), ok: true, amount: 0, formula: t("nu se aplică (firma nu e înregistrată în scopuri de TVA, conform ANAF)", "not applicable (the company isn't VAT-registered, per ANAF)"), byPlatform: share(0), from: vat.from, na: true });
  } else if (vat.ok && vatBase.ok) {
    const amount = round2(totals.gross - vatBase.value);
    lines.push({ id: "tva", label: t("TVA", "VAT"), authority: t("ANAF, D300 prin contabil", "ANAF, D300 via your accountant"), ok: true, amount, formula: `${num1(totals.gross)} × ${vat.value.procent}/${100 + vat.value.procent}`, byPlatform: share(amount), from: vat.from });
  } else {
    lines.push({ id: "tva", label: t("TVA", "VAT"), authority: t("ANAF, D300 prin contabil", "ANAF, D300 via your accountant"), ok: false, gap: vat.ok ? "" : vat.gap, ruleId: "tva.bilete.cota" });
  }

  // Eveniment în altă țară: taxele românești pe bilete nu se aplică; obligațiile de acolo vin din pachetul țării.
  const country = (ev?.country || "RO").toUpperCase();
  if (country !== "RO") lines.length = 0;
  const dueTotal = round2(lines.reduce((a, l) => a + (l.ok ? l.amount : 0), 0));
  return { eventId, computedOn: on, totals, platforms, fx, fxGap, vatBase, profile, lines, dueTotal, gaps: lines.filter((l) => !l.ok).length, country };
}
