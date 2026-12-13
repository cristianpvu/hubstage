import { getDb } from "../db.ts";
import type { EventRow } from "../events.ts";
import { computeDeclarations } from "./declaratii.ts";
import { pace } from "./insights.ts";
import { metaOf } from "./sales.ts";
import { saveMeta } from "../channels.ts";
import { lei } from "../../components/format.ts";
import { t } from "../../i18n.ts";
import { money } from "../../components/format.ts";

// Bugetul evenimentului: venituri și costuri, acum (din ce s-a vândut), la eveniment (după prognoză) și la sală plină.
// Ce știm din date intră singur: încasările, comisioanele platformelor, taxele și drepturile din Declarații, bugetul de
// reclamă din linkurile de tracking. Organizatorul adaugă doar costurile lui și deal-ul cu artistul.
// Taxele pe scenarii se scalează cu încasările (aceeași pondere ca acum); suma exactă rămâne cea din Declarații.

export type Deal = { tip: "fix" | "procent" | "versus"; garantie: number; procent: number; avans: number; artist?: string };
export type CostLine = { id: string; categorie: string; nume: string; suma: number; platit: boolean };
export type IncomeLine = { id: string; nume: string; suma: number; incasat: boolean };
export type Budget = { deal: Deal; costuri: CostLine[]; venituri: IncomeLine[] };

export const COST_CATS = ["Sală", "Producție (sunet, lumini, scenă)", "Personal și securitate", "Marketing", "Asigurare", "Transport și cazare artiști", "Altele"] as const;
/** Categoria se salvează în română (cheia); se afișează în limba utilizatorului. */
export const costCatName = (c: string) => t(c, ({
  "Sală": "Venue", "Producție (sunet, lumini, scenă)": "Production (sound, lights, stage)", "Personal și securitate": "Staff and security",
  "Marketing": "Marketing", "Asigurare": "Insurance", "Transport și cazare artiști": "Artist travel and accommodation", "Altele": "Other",
} as Record<string, string>)[c] ?? c);

const DEFAULT: Budget = { deal: { tip: "fix", garantie: 0, procent: 0, avans: 0 }, costuri: [], venituri: [] };
export const budgetOf = (e: EventRow): Budget => ({ ...DEFAULT, ...((metaOf(e) as { buget?: Budget }).buget ?? {}) });

export type Column = {
  key: "acum" | "prognoza" | "plin"; label: string; tickets: number; gross: number; otherIncome: number;
  commission: number; taxes: number; marketing: number; artist: number; fixed: number; result: number;
};

export type BudgetReport = {
  budget: Budget; columns: Column[]; perTicketNet: number; breakEven: number | null; sold: number; capacity: number;
  daysToBreakEven: number | null; taxShare: number; commissionShare: number; adSpend: number; taxGaps: number;
  settlement: { nbor: number; artist: number; avans: number; rest: number; basis: string };
};

/** Cât ia artistul din încasările nete (după taxe și comisioane), după tipul deal-ului. */
export function artistPay(d: Deal, net: number): number {
  const pct = (net * d.procent) / 100;
  return d.tip === "fix" ? d.garantie : d.tip === "procent" ? pct : Math.max(d.garantie, pct);
}

export function budgetReport(e: EventRow, now: string): BudgetReport {
  const b = budgetOf(e);
  const rep = computeDeclarations(e.id, now);
  const pc = pace(e, now);
  const gross = rep.totals.gross;
  const taxShare = gross ? rep.dueTotal / gross : 0;
  const commissionShare = gross ? rep.totals.commission / gross : 0;
  const avg = rep.totals.tickets ? gross / rep.totals.tickets : (metaOf(e).categories ?? [])[0]?.price ?? 0;
  const adSpend = (getDb().prepare("SELECT COALESCE(SUM(spend),0) s FROM tracking_links WHERE event_id = ?").get(e.id) as { s: number }).s;
  const fixed = b.costuri.reduce((a, c) => a + c.suma, 0);
  const otherIncome = b.venituri.reduce((a, v) => a + v.suma, 0);
  const capacity = e.capacity ?? 0;

  const col = (key: Column["key"], label: string, tickets: number): Column => {
    const g = key === "acum" ? gross : tickets * avg;
    const commission = g * commissionShare, taxes = g * taxShare;
    const artist = artistPay(b.deal, g - commission - taxes);
    return { key, label, tickets, gross: g, otherIncome, commission, taxes, marketing: adSpend, artist, fixed, result: g + otherIncome - commission - taxes - adSpend - artist - fixed };
  };
  const columns = [col("acum", t("Acum", "Now"), rep.totals.tickets), col("prognoza", t("La eveniment (prognoză)", "At the event (forecast)"), Math.round(pc.projected)), ...(capacity ? [col("plin", t("Sală plină", "Full house"), capacity)] : [])];

  // Pragul: cel mai mic număr de bilete la care rezultatul devine ≥ 0 (cu deal-ul și costurile de acum).
  const perTicketNet = avg * (1 - commissionShare - taxShare);
  let breakEven: number | null = null;
  if (perTicketNet > 0) {
    const top = Math.max(capacity, rep.totals.tickets) * 3 || 100000;
    const step = Math.max(1, Math.round(top / 6000));
    for (let n = 0; n <= top; n += step) {
      const net = n * perTicketNet;
      if (net + otherIncome - adSpend - fixed - artistPay(b.deal, net) >= 0) { breakEven = n; break; }
    }
  }
  const daysToBreakEven = breakEven != null && breakEven > rep.totals.tickets && pc.rate7 > 0 ? Math.ceil((breakEven - rep.totals.tickets) / pc.rate7) : null;

  const nbor = gross - rep.totals.commission - rep.dueTotal;
  const artist = artistPay(b.deal, nbor);
  return {
    budget: b, columns, perTicketNet, breakEven, sold: rep.totals.tickets, capacity, daysToBreakEven, taxShare, commissionShare, adSpend, taxGaps: rep.gaps,
    settlement: {
      nbor, artist, avans: b.deal.avans, rest: artist - b.deal.avans,
      basis: b.deal.tip === "fix" ? t("onorariu fix", "flat fee") : b.deal.tip === "procent" ? t(`${b.deal.procent}% din încasările nete`, `${b.deal.procent}% of net revenue`) : t(`cel mai mare dintre ${money(Math.round(b.deal.garantie))} și ${b.deal.procent}% din încasările nete`, `the greater of ${money(Math.round(b.deal.garantie))} and ${b.deal.procent}% of net revenue`),
    },
  };
}

// ── Modificări (din pagina Buget) ──
const num = (v: unknown) => { const n = Number(String(v ?? "").replace(/\./g, "").replace(",", ".")); return Number.isFinite(n) && n >= 0 ? n : 0; };
const save = (eventId: string, f: (b: Budget) => void) => saveMeta(eventId, (m) => { const x = m as { buget?: Budget }; const b = { ...DEFAULT, ...(x.buget ?? {}) }; f(b); x.buget = b; });

export function setDeal(eventId: string, d: Partial<Record<keyof Deal, unknown>>) {
  const tip = d.tip === "procent" || d.tip === "versus" ? d.tip : "fix";
  const procent = num(d.procent);
  if (procent > 100) throw new Error(t("Procentul artistului trebuie să fie între 0 și 100.", "The artist percentage must be between 0 and 100."));
  save(eventId, (b) => { b.deal = { tip, garantie: num(d.garantie), procent, avans: num(d.avans), artist: String(d.artist ?? "").trim().slice(0, 80) || undefined }; });
}
export function addCost(eventId: string, c: { categorie: string; nume: string; suma: unknown; platit: boolean }) {
  const suma = num(c.suma);
  if (!suma) throw new Error(t("Scrie suma costului.", "Enter the cost amount."));
  const nume = c.nume.trim().slice(0, 80) || c.categorie;
  save(eventId, (b) => { b.costuri = [...b.costuri, { id: Math.random().toString(36).slice(2, 9), categorie: (COST_CATS as readonly string[]).includes(c.categorie) ? c.categorie : "Altele", nume, suma, platit: c.platit }]; });
}
export function addIncome(eventId: string, v: { nume: string; suma: unknown; incasat: boolean }) {
  const suma = num(v.suma);
  if (!suma || !v.nume.trim()) throw new Error(t("Scrie de unde vin banii și suma (ex. Sponsor principal, 50000).", "Enter where the money comes from and the amount (e.g. Main sponsor, 50000)."));
  save(eventId, (b) => { b.venituri = [...b.venituri, { id: Math.random().toString(36).slice(2, 9), nume: v.nume.trim().slice(0, 80), suma, incasat: v.incasat }]; });
}
export function removeLine(eventId: string, id: string) {
  save(eventId, (b) => { b.costuri = b.costuri.filter((c) => c.id !== id); b.venituri = b.venituri.filter((v) => v.id !== id); });
}
export function togglePaid(eventId: string, id: string) {
  save(eventId, (b) => { b.costuri = b.costuri.map((c) => (c.id === id ? { ...c, platit: !c.platit } : c)); b.venituri = b.venituri.map((v) => (v.id === id ? { ...v, incasat: !v.incasat } : v)); });
}
