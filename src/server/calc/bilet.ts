import { resolveRule, today } from "../legal/rules.ts";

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
];

const round2 = (n: number) => Math.round(n * 100) / 100;

/** Cotele pe care le cere un calcul pe bilet, ca date simple (pentru componentele client, ex. Simulatorul). */
export function ticketRates(on: string = today()) {
  const vat = resolveRule<{ procent: number }>("tva.bilete.cota", on);
  const rates = PARTS.map((p) => {
    const r = resolveRule<{ procent?: number }>(p.ruleId, on);
    if (!r.ok) return { ...p, pct: null as number | null, gap: r.gap };
    if (r.value.procent == null) return { ...p, pct: null, gap: "cota efectivă depinde de o hotărâre locală care nu e încă sursă verificată" };
    return { ...p, pct: r.value.procent, gap: null as string | null };
  });
  const cr = resolveRule<{ lei_per_bilet?: number }>("crucea-rosie.timbru", on);
  return {
    vat: vat.ok ? vat.value.procent : null,
    vatGap: vat.ok ? null : vat.gap,
    rates,
    perTicket: cr.ok && cr.value.lei_per_bilet != null ? cr.value.lei_per_bilet : null,
    perTicketGap: cr.ok ? (cr.value.lei_per_bilet == null ? "regula nu are sumă pe bilet" : null) : cr.gap,
  };
}

export function ticketBreakdown(price: number, commissionPct: number, on: string = today()) {
  const R = ticketRates(on);
  const parts: TicketPart[] = [];
  const base = R.vat != null ? price / (1 + R.vat / 100) : null;
  parts.push(R.vat != null
    ? { id: "tva", label: `TVA ${R.vat}%`, ok: true, amount: round2(price - (base as number)), pct: R.vat, kind: "tva" }
    : { id: "tva", label: "TVA", ok: false, gap: R.vatGap ?? "", ruleId: "tva.bilete.cota" });
  for (const r of R.rates) {
    if (r.pct == null || base == null) parts.push({ id: r.id, label: r.label, ok: false, gap: r.pct == null ? (r.gap ?? "") : "baza fără TVA lipsește (regula TVA)", ruleId: r.ruleId });
    else parts.push({ id: r.id, label: `${r.label} ${String(r.pct).replace(".", ",")}%`, ok: true, amount: round2((base * r.pct) / 100), pct: r.pct, kind: "drept" });
  }
  parts.push(R.perTicket != null
    ? { id: "crucea-rosie", label: "Crucea Roșie", ok: true, amount: R.perTicket, pct: null, kind: "fix" }
    : { id: "crucea-rosie", label: "Crucea Roșie", ok: false, gap: R.perTicketGap ?? "", ruleId: "crucea-rosie.timbru" });

  const commission = round2((price * commissionPct) / 100);
  const gaps = parts.filter((p) => !p.ok).length;
  const taxes = round2(parts.reduce((a, p) => a + (p.ok ? p.amount : 0), 0));
  return {
    price, commissionPct, commission, parts, gaps,
    taxes: gaps ? null : taxes,
    stage: gaps ? null : round2(price - taxes - commission),
  };
}
