import { appliesTo, declarationRules, resolveRule, today } from "../legal/rules.ts";
import { computeTax, type TaxValue } from "./taxe.ts";
import { convert } from "../fx.ts";
import { BASE } from "../../money.ts";
import { t } from "../../i18n.ts";
import { num1 } from "../../components/format.ts";

// Ce se întâmplă cu un bilet de un anumit preț: TVA, drepturi și timbre (din regulile verificate), comisionul
// platformei (din contracte / rapoarte) și ce rămâne pentru scenă. Folosit de Chitanță și de Simulator.
// O regulă neverificată apare ca gol; totalurile „taxe” și „scena” se dau doar când nu lipsește nimic.

export type TicketPart =
  | { id: string; label: string; ok: true; amount: number; pct: number | null; kind: "tva" | "drept" | "fix" }
  | { id: string; label: string; ok: false; gap: string; ruleId: string };

// Taxele de pe bilet vin din reguli (aceeași listă ca în Declarații).
const taxParts = () => declarationRules().map((d) => ({ id: d.declId, label: d.label, ruleId: d.ruleId }));

const round2 = (n: number) => Math.round(n * 100) / 100;

/**
 * Cotele pe care le cere un calcul pe bilet, ca date simple (pentru componentele client, ex. Simulatorul).
 * `mode` spune cum se aplică cota (vezi calc/taxe.ts); taxele care nu se aplică tipului de eveniment sunt omise.
 */
export function ticketRates(on: string = today(), eventKind?: string) {
  const vat = resolveRule<{ procent: number }>("tva.bilete.cota", on);
  const rates = taxParts().flatMap((p) => {
    const r = resolveRule<TaxValue>(p.ruleId, on);
    if (!r.ok) return [{ ...p, pct: null as number | null, perTicket: null as number | null, mode: null as string | null, gap: r.gap as string | null }];
    if (!appliesTo(r.from, eventKind)) return [];
    if (r.value.lei_per_bilet != null) return [{ ...p, pct: null, perTicket: r.value.lei_per_bilet, mode: "fix", gap: null }];
    if (r.value.procent == null) return [{ ...p, pct: null, perTicket: null, mode: null, gap: t("cota efectivă depinde de o hotărâre locală care nu e încă sursă verificată", "the actual rate depends on a local council decision that isn't a verified source yet") }];
    const mode = r.value.se_adauga_la_pret ? "adaugat" : r.value.baza === "pret_bilet" ? "pret" : "fara_tva";
    return [{ ...p, pct: r.value.procent, perTicket: null, mode, gap: null }];
  });
  return { vat: vat.ok ? vat.value.procent : null, vatGap: vat.ok ? null : vat.gap, rates };
}

/**
 * `currency` = moneda prețului (a evenimentului). Cotele procentuale se aplică la fel în orice monedă; o sumă fixă pe
 * bilet e în lei (așa o dă legea) și se arată în moneda prețului la cursul BNR din ziua calculului.
 */
export function ticketBreakdown(price: number, commissionPct: number, on: string = today(), eventKind?: string, platitorTva = true, currency: string = BASE) {
  const vat = resolveRule<{ procent: number }>("tva.bilete.cota", on);
  // Firma neplătitoare de TVA (ANAF) nu are TVA în preț: baza e prețul întreg.
  const base = !platitorTva ? price : vat.ok ? price / (1 + vat.value.procent / 100) : null;
  const parts: TicketPart[] = !platitorTva ? [] : [vat.ok
    ? { id: "tva", label: `${t("TVA", "VAT")} ${num1(vat.value.procent)}%`, ok: true, amount: round2(price - (base as number)), pct: vat.value.procent, kind: "tva" }
    : { id: "tva", label: t("TVA", "VAT"), ok: false, gap: vat.gap, ruleId: "tva.bilete.cota" }];
  for (const p of taxParts()) {
    const r = resolveRule<TaxValue>(p.ruleId, on);
    if (!r.ok) { parts.push({ id: p.id, label: p.label, ok: false, gap: r.gap, ruleId: p.ruleId }); continue; }
    let tax = computeTax(r.value, r.from, { gross: price, tickets: 1, vatBase: base, eventKind });
    if (tax.ok && r.value.lei_per_bilet != null && currency !== BASE) {
      const c = convert(tax.amount, BASE, currency, on);
      tax = c.ok ? { ...tax, amount: c.amount } : { ok: false, gap: c.gap };
    }
    if (!tax.ok) parts.push({ id: p.id, label: p.label, ok: false, gap: tax.gap, ruleId: p.ruleId });
    else if (tax.applies) parts.push({ id: p.id, label: tax.pct != null ? `${p.label} ${num1(tax.pct)}%` : p.label, ok: true, amount: tax.amount, pct: tax.pct, kind: tax.pct != null ? "drept" : "fix" });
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
