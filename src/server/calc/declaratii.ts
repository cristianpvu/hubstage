import { getDb } from "../db.ts";
import { declarationRules, resolveRule, today, type Provenance } from "../legal/rules.ts";
import { computeTax, type TaxValue } from "./taxe.ts";

// Calculul declarațiilor pentru un eveniment, din vânzările confirmate de pe toate platformele.
// Determinist: aceleași vânzări și aceleași reguli verificate dau aceeași sumă. Fiecare sumă vine cu proveniența
// regulii (act, articol, citat, cine a verificat). O declarație a cărei regulă nu e verificată nu primește o sumă
// „estimativă”: apare cu golul și motivul, ca organizatorul să știe exact ce lipsește.

export type PlatformTotals = { platformId: string; name: string; color: string | null; tickets: number; gross: number; commission: number };

export type DeclarationLine =
  | { id: string; label: string; authority: string; ok: true; amount: number; formula: string; byPlatform: Record<string, number>; from: Provenance }
  | { id: string; label: string; authority: string; ok: false; gap: string; ruleId: string };

export type DeclarationsReport = {
  eventId: string;
  computedOn: string;
  totals: { tickets: number; gross: number; commission: number };
  platforms: PlatformTotals[];
  vatBase: { ok: true; value: number; from: Provenance | null } | { ok: false; gap: string };
  /** Pentru cine e calculat: firma proprietară (din ANAF) și tipul evenimentului. */
  profile: { firma: string | null; cui: string | null; formaJuridica: string | null; platitorTva: boolean | null; tipEveniment: string | null };
  lines: DeclarationLine[];
  dueTotal: number;      // suma declarațiilor calculabile
  gaps: number;          // câte declarații nu se pot calcula încă
};

const round2 = (n: number) => Math.round(n * 100) / 100;

export function platformTotals(eventId: string): PlatformTotals[] {
  return getDb()
    .prepare(
      `SELECT p.id platformId, p.name, p.color, COALESCE(SUM(l.tickets),0) tickets, COALESCE(SUM(l.gross),0) gross, COALESCE(SUM(l.commission),0) commission
       FROM platforms p
       JOIN sales_lines l ON l.platform_id = p.id
       JOIN sales_reports r ON r.id = l.report_id AND r.status = 'confirmat'
       WHERE l.event_id = ? GROUP BY p.id ORDER BY gross DESC`,
    )
    .all(eventId) as PlatformTotals[];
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

export function computeDeclarations(eventId: string, on: string = today()): DeclarationsReport {
  const platforms = platformTotals(eventId);
  const totals = platforms.reduce((a, p) => ({ tickets: a.tickets + p.tickets, gross: a.gross + p.gross, commission: a.commission + p.commission }), { tickets: 0, gross: 0, commission: 0 });

  const vat = resolveRule<{ procent: number; inclus_in_pret?: boolean }>("tva.bilete.cota", on);
  const ev = getDb().prepare(
    `SELECT e.kind, o.denumire, o.cui, o.platitor_tva, json_extract(o.anaf_raw, '$.date_generale.forma_juridica') AS forma
     FROM events e LEFT JOIN organizations o ON o.user_id = e.owner_id WHERE e.id = ?`,
  ).get(eventId) as { kind: string; denumire: string | null; cui: string | null; platitor_tva: number | null; forma: string | null } | undefined;
  const profile = {
    firma: ev?.denumire ?? null, cui: ev?.cui ?? null, formaJuridica: ev?.forma || null,
    platitorTva: ev?.platitor_tva == null ? null : ev.platitor_tva === 1, tipEveniment: ev?.kind ?? null,
  };
  // Firma neînregistrată în scopuri de TVA (registrul ANAF) nu are TVA în preț: baza „fără TVA” e chiar încasarea.
  const noVat = profile.platitorTva === false;
  const share = (amount: number) =>
    Object.fromEntries(platforms.map((p) => [p.platformId, totals.gross ? round2((amount * p.gross) / totals.gross) : 0]));

  const vatBase = noVat
    ? { ok: true as const, value: totals.gross, from: null }
    : vat.ok
      ? { ok: true as const, value: round2(totals.gross / (1 + vat.value.procent / 100)), from: vat.from }
      : { ok: false as const, gap: `TVA: ${vat.gap}` };

  const kind = ev?.kind;
  // O declarație poate avea câte o regulă pe tip de eveniment (ex. UCMR-ADA: spectacol / festival): păstrăm, pentru
  // fiecare declarație, regula care se aplică evenimentului; dacă niciuna nu se aplică, prima (care spune „nu se aplică”).
  const lines: DeclarationLine[] = pickPerDeclaration(declarationRules().map((s) => {
    const base = { id: s.declId, label: s.label, authority: s.authority };
    const r = resolveRule<TaxValue>(s.ruleId, on);
    if (!r.ok) return { ...base, ok: false, gap: r.gap, ruleId: s.ruleId };
    const tax = computeTax(r.value, r.from, { gross: totals.gross, tickets: totals.tickets, vatBase: vatBase.ok ? vatBase.value : null, eventKind: kind });
    if (!tax.ok) return { ...base, ok: false, gap: tax.gap, ruleId: s.ruleId };
    return { ...base, ok: true, amount: tax.amount, formula: tax.formula, byPlatform: share(tax.amount), from: r.from, applies: tax.applies };
  }));

  if (noVat && vat.ok) {
    lines.push({ id: "tva", label: "TVA", authority: "ANAF, D300 prin contabil", ok: true, amount: 0, formula: "nu se aplică (firma nu e înregistrată în scopuri de TVA, conform ANAF)", byPlatform: share(0), from: vat.from });
  } else if (vat.ok && vatBase.ok) {
    const amount = round2(totals.gross - vatBase.value);
    lines.push({ id: "tva", label: "TVA", authority: "ANAF, D300 prin contabil", ok: true, amount, formula: `${totals.gross} × ${vat.value.procent}/${100 + vat.value.procent}`, byPlatform: share(amount), from: vat.from });
  } else {
    lines.push({ id: "tva", label: "TVA", authority: "ANAF, D300 prin contabil", ok: false, gap: vat.ok ? "" : vat.gap, ruleId: "tva.bilete.cota" });
  }

  const dueTotal = round2(lines.reduce((a, l) => a + (l.ok ? l.amount : 0), 0));
  return { eventId, computedOn: on, totals, platforms, vatBase, profile, lines, dueTotal, gaps: lines.filter((l) => !l.ok).length };
}
