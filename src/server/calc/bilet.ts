import { appliesTo, resolveRule, today } from "../legal/rules.ts";
import { computeTax, type TaxValue } from "./taxe.ts";

// Ce se întâmplă cu un bilet de un anumit preț: TVA, drepturi și timbre (din regulile verificate), comisionul
// platformei (din contracte / rapoarte) și ce rămâne pentru scenă. Folosit de Chitanță și de Simulator.
// O regulă neverificată apare ca gol; totalurile „taxe” și „scena” se dau doar când nu lipsește nimic.

export type TicketPart =
  | { id: string; label: string; ok: true; amount: number; pct: number | null; kind: "tva" | "drept" | "fix" }
  | { id: string; label: string; ok: false; gap: string; ruleId: string };

const PARTS = [
  { id: "ucmr-ada", label: "UCMR-ADA", ruleId: "ucmr-ada.remuneratie" },
  { id: "timbru-muzical", label: "Timbru muzical", ruleId: "timbru.muzical.cota" },
  { id: "impozit-spectacole", label: "Impozit spectacole", ruleId: "impozit.spectacole.cota" },
  { id: "credidam", label: "CREDIDAM", ruleId: "credidam.remuneratie" },
  { id: "upfr", label: "UPFR", ruleId: "upfr.remuneratie" },
  { id: "timbru-teatral", label: "Timbru teatral", ruleId: "timbru.teatral.cota" },
  { id: "timbru-cinematografic", label: "Timbru cinematografic", ruleId: "timbru.cinematografic.cota" },
  { id: "timbru-divertisment", label: "Timbru divertisment", ruleId: "timbru.divertisment.cota" },
];

const round2 = (n: number) => Math.round(n * 100) / 100;

/**
 * Cotele pe care le cere un calcul pe bilet, ca date simple (pentru componentele client, ex. Simulatorul).
 * `mode` spune cum se aplică cota (vezi calc/taxe.ts); taxele care nu se aplică tipului de eveniment sunt omise.
 */
export function ticketRates(on: string = today(), eventKind?: string) {
  const vat = resolveRule<{ procent: number }>("tva.bilete.cota", on);
  const rates = [...PARTS, { id: "crucea-rosie", label: "Crucea Roșie", ruleId: "crucea-rosie.timbru" }].flatMap((p) => {
    const r = resolveRule<TaxValue>(p.ruleId, on);
    if (!r.ok) return [{ ...p, pct: null as number | null, perTicket: null as number | null, mode: null as string | null, gap: r.gap as string | null }];
    if (!appliesTo(r.from, eventKind)) return [];
    if (r.value.lei_per_bilet != null) return [{ ...p, pct: null, perTicket: r.value.lei_per_bilet, mode: "fix", gap: null }];
    if (r.value.procent == null) return [{ ...p, pct: null, perTicket: null, mode: null, gap: "cota efectivă depinde de o hotărâre locală care nu e încă sursă verificată" }];
    const mode = r.value.se_adauga_la_pret ? "adaugat" : r.value.baza === "pret_bilet" ? "pret" : "fara_tva";
    return [{ ...p, pct: r.value.procent, perTicket: null, mode, gap: null }];
  });
  return { vat: vat.ok ? vat.value.procent : null, vatGap: vat.ok ? null : vat.gap, rates };
}

export function ticketBreakdown(price: number, commissionPct: number, on: string = today(), eventKind?: string) {
  const vat = resolveRule<{ procent: number }>("tva.bilete.cota", on);
  const base = vat.ok ? price / (1 + vat.value.procent / 100) : null;
  const parts: TicketPart[] = [vat.ok
    ? { id: "tva", label: `TVA ${vat.value.procent}%`, ok: true, amount: round2(price - (base as number)), pct: vat.value.procent, kind: "tva" }
    : { id: "tva", label: "TVA", ok: false, gap: vat.gap, ruleId: "tva.bilete.cota" }];
  for (const p of [...PARTS, { id: "crucea-rosie", label: "Crucea Roșie", ruleId: "crucea-rosie.timbru" }]) {
    const r = resolveRule<TaxValue>(p.ruleId, on);
    if (!r.ok) { parts.push({ id: p.id, label: p.label, ok: false, gap: r.gap, ruleId: p.ruleId }); continue; }
    const tax = computeTax(r.value, r.from, { gross: price, tickets: 1, vatBase: base, eventKind });
    if (!tax.ok) parts.push({ id: p.id, label: p.label, ok: false, gap: tax.gap, ruleId: p.ruleId });
    else if (tax.applies) parts.push({ id: p.id, label: tax.pct != null ? `${p.label} ${String(tax.pct).replace(".", ",")}%` : p.label, ok: true, amount: tax.amount, pct: tax.pct, kind: tax.pct != null ? "drept" : "fix" });
  }

  const commission = round2((price * commissionPct) / 100);
  const gaps = parts.filter((p) => !p.ok).length;
  const taxes = round2(parts.reduce((a, p) => a + (p.ok ? p.amount : 0), 0));
  return {
    price, commissionPct, commission, parts, gaps,
    taxes: gaps ? null : taxes,
    stage: gaps ? null : round2(price - taxes - commission),
  };
}
