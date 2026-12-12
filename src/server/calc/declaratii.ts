import { getDb } from "../db.ts";
import { resolveRule, today, type Provenance } from "../legal/rules.ts";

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
  vatBase: { ok: true; value: number; from: Provenance } | { ok: false; gap: string };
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

type Spec = { id: string; label: string; authority: string; ruleId: string; base: "fara_tva" | "bilete" };

// Ce declarații se calculează. Cota și baza vin din reguli; aici e doar lista și autoritatea căreia i se depune.
const SPECS: Spec[] = [
  { id: "ucmr-ada", label: "UCMR-ADA", authority: "drepturi de autor", ruleId: "ucmr-ada.remuneratie", base: "fara_tva" },
  { id: "timbru-muzical", label: "Timbru muzical", authority: "Ministerul Culturii", ruleId: "timbru.muzical.cota", base: "fara_tva" },
  { id: "impozit-spectacole", label: "Impozit pe spectacole", authority: "primăria localității", ruleId: "impozit.spectacole.cota", base: "fara_tva" },
  { id: "credidam", label: "CREDIDAM", authority: "drepturi artiști interpreți", ruleId: "credidam.remuneratie", base: "fara_tva" },
  { id: "upfr", label: "UPFR", authority: "producători de fonograme", ruleId: "upfr.remuneratie", base: "fara_tva" },
  { id: "crucea-rosie", label: "Crucea Roșie", authority: "timbru pe bilet", ruleId: "crucea-rosie.timbru", base: "bilete" },
];

export function computeDeclarations(eventId: string, on: string = today()): DeclarationsReport {
  const platforms = platformTotals(eventId);
  const totals = platforms.reduce((a, p) => ({ tickets: a.tickets + p.tickets, gross: a.gross + p.gross, commission: a.commission + p.commission }), { tickets: 0, gross: 0, commission: 0 });

  const vat = resolveRule<{ procent: number; inclus_in_pret?: boolean }>("tva.bilete.cota", on);
  const share = (amount: number) =>
    Object.fromEntries(platforms.map((p) => [p.platformId, totals.gross ? round2((amount * p.gross) / totals.gross) : 0]));

  const vatBase = vat.ok
    ? { ok: true as const, value: round2(totals.gross / (1 + vat.value.procent / 100)), from: vat.from }
    : { ok: false as const, gap: `TVA: ${vat.gap}` };

  const lines: DeclarationLine[] = SPECS.map((s) => {
    const r = resolveRule<{ procent?: number; procent_max?: number; lei_per_bilet?: number }>(s.ruleId, on);
    if (!r.ok) return { id: s.id, label: s.label, authority: s.authority, ok: false, gap: r.gap, ruleId: s.ruleId };
    if (s.base === "bilete") {
      if (r.value.lei_per_bilet == null) return { id: s.id, label: s.label, authority: s.authority, ok: false, gap: "regula nu are sumă pe bilet", ruleId: s.ruleId };
      const amount = round2(totals.tickets * r.value.lei_per_bilet);
      return { id: s.id, label: s.label, authority: s.authority, ok: true, amount, formula: `${totals.tickets} bilete × ${r.value.lei_per_bilet} lei`, byPlatform: share(amount), from: r.from };
    }
    if (!vatBase.ok) return { id: s.id, label: s.label, authority: s.authority, ok: false, gap: vatBase.gap, ruleId: s.ruleId };
    // Pentru impozitul pe spectacole legea dă o cotă maximă; cota reală e a consiliului local. Până avem HCL-ul ca
    // sursă verificată, nu calculăm pe maxim: ar fi o presupunere.
    const pct = r.value.procent;
    if (pct == null) return { id: s.id, label: s.label, authority: s.authority, ok: false, gap: "cota efectivă depinde de hotărârea consiliului local, care nu e încă sursă verificată", ruleId: s.ruleId };
    const amount = round2((vatBase.value * pct) / 100);
    return { id: s.id, label: s.label, authority: s.authority, ok: true, amount, formula: `${vatBase.value} × ${pct}%`, byPlatform: share(amount), from: r.from };
  });

  if (vat.ok && vatBase.ok) {
    const amount = round2(totals.gross - vatBase.value);
    lines.push({ id: "tva", label: "TVA", authority: "ANAF, D300 prin contabil", ok: true, amount, formula: `${totals.gross} × ${vat.value.procent}/${100 + vat.value.procent}`, byPlatform: share(amount), from: vat.from });
  } else {
    lines.push({ id: "tva", label: "TVA", authority: "ANAF, D300 prin contabil", ok: false, gap: vat.ok ? "" : vat.gap, ruleId: "tva.bilete.cota" });
  }

  const dueTotal = round2(lines.reduce((a, l) => a + (l.ok ? l.amount : 0), 0));
  return { eventId, computedOn: on, totals, platforms, vatBase, lines, dueTotal, gaps: lines.filter((l) => !l.ok).length };
}
