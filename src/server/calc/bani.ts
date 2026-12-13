import { getDb, json } from "../db.ts";
import type { EventRow } from "../events.ts";
import { computeDeclarations } from "./declaratii.ts";
import { decont } from "./decont.ts";
import { deadlineFor } from "./termene.ts";
import { metaOf } from "./sales.ts";
import { convert } from "../fx.ts";
import { artistPay, budgetOf } from "./buget.ts";
import { t } from "../../i18n.ts";
import { money, periodText } from "../../components/format.ts";

// Bani: câți bani are organizatorul ACUM și câți poate cheltui. Vânzarea nu înseamnă bani în cont: o parte stă la
// platforme până la decont, o parte e încă la cumpărători (rate), iar din ce a intrat o parte nu e a lui (taxe,
// drepturi de autor, rezerva pentru retururi). Plus prognoza contului săptămână cu săptămână.
// Termenele de plată ale platformelor sunt termeni comerciali din contract (events.meta.contracts), nu reguli legale.

const DAY = 86400000;
const iso = (t: number) => new Date(t).toISOString().slice(0, 10);
const at = (d: string) => Date.parse(d.slice(0, 10));
const r2 = (n: number) => Math.round(n * 100) / 100;

export type Installment = { due: string; amount: number; paid_on: string | null };
export type PlanRow = {
  id: number; platform_id: string; category: string | null; financer: "organizator" | "bnpl" | "card"; order_ref: string | null;
  tickets: number; total: number; schedule: Installment[]; status: "in_curs" | "achitat" | "anulat";
};

export function plansOf(eventId: string): PlanRow[] {
  return (getDb().prepare("SELECT * FROM installment_plans WHERE event_id = ? ORDER BY id").all(eventId) as (Omit<PlanRow, "schedule"> & { schedule: string })[])
    .map((p) => ({ ...p, schedule: json<Installment[]>(p.schedule, []) }));
}

export type Rates = {
  plans: number; tickets: number; total: number; paid: number; outstanding: number; overdue: number; overdueAmount: number;
  defaulted: number; toBlock: number; byFinancer: Record<string, { plans: number; total: number; outstanding: number }>;
  upcoming: { due: string; amount: number }[];
};

/** Ratele unui eveniment: cât s-a plătit, cât mai e de încasat, ce e întârziat și ce bilete nu se activează la intrare. */
export function rates(eventId: string, now: string): Rates {
  const ps = plansOf(eventId);
  const out: Rates = { plans: 0, tickets: 0, total: 0, paid: 0, outstanding: 0, overdue: 0, overdueAmount: 0, defaulted: 0, toBlock: 0, byFinancer: {}, upcoming: [] };
  for (const p of ps) {
    const paid = p.schedule.filter((s) => s.paid_on).reduce((a, s) => a + s.amount, 0);
    const late = p.schedule.filter((s) => !s.paid_on && at(s.due) < at(now));
    const f = (out.byFinancer[p.financer] ??= { plans: 0, total: 0, outstanding: 0 });
    f.plans++; f.total += p.total;
    out.plans++; out.tickets += p.tickets; out.total += p.total;
    if (p.status === "anulat") { out.defaulted++; continue; }
    // Prin BNPL sau rate pe card, finanțatorul plătește tot de la început: pentru organizator biletul e încasat.
    if (p.financer !== "organizator") { out.paid += p.total; continue; }
    out.paid += paid;
    out.outstanding += p.total - paid;
    f.outstanding += p.total - paid;
    if (late.length) { out.overdue++; out.overdueAmount += late.reduce((a, s) => a + s.amount, 0); }
    if (p.status !== "achitat" && paid < p.total) out.toBlock += p.tickets;
    for (const s of p.schedule) if (!s.paid_on && at(s.due) >= at(now)) out.upcoming.push({ due: s.due, amount: s.amount });
  }
  out.outstanding = r2(out.outstanding); out.paid = r2(out.paid); out.overdueAmount = r2(out.overdueAmount);
  return out;
}

export type ChannelCash = {
  platformId: string; name: string; color: string | null; own: boolean;
  gross: number; outstanding: number; commission: number; owed: number; received: number; atPlatform: number;
  nextPayout: string | null; payoutRule: string;
  /** Câte zile ține platforma banii, în medie ponderată cu suma: de la vânzare până la virament (primit sau programat). */
  holdDays: number | null;
};

export type CashFlowWeek = { week: string; inflow: number; outflow: number; balance: number; items: string[] };

export type Cash = {
  sold: number; collected: number; outstanding: number; commission: number; atPlatform: number; inBank: number;
  taxesDue: number; taxesPaid: number; refundReserve: number; setAside: number; free: number;
  /** Din Buget: costurile încă neplătite și ce mai ai de dat artistului (după deal, minus avans). */
  costsDue: number; artistDue: number;
  channels: ChannelCash[]; rates: Rates; flow: CashFlowWeek[]; minBalance: { week: string; balance: number } | null;
  missingTerms: string[];
  /** Declarații care încă nu se pot calcula: „poți cheltui” e atunci o limită de sus. */
  taxGaps: number;
};

/** Poziția de numerar a unui eveniment la data `now`. */
export function cash(e: EventRow, now: string): Cash {
  const db = getDb();
  const rep = computeDeclarations(e.id, now);
  const dec = decont(e);
  const m = metaOf(e);
  const contracts = m.contracts ?? {};
  const kinds = new Map((db.prepare("SELECT id, kind FROM platforms").all() as { id: string; kind: string }[]).map((p) => [p.id, p.kind]));
  const rt = rates(e.id, now);
  const plans = plansOf(e.id);
  const eventDay = e.starts_at.slice(0, 10);
  const missingTerms: string[] = [];
  // Viramentele pot fi în altă monedă (a contractului); aici totul e în lei, ca declarațiile, la cursul BNR de azi.
  const ron = (amount: number, cur: string) => { const c = convert(amount, cur, "RON", now); return c.ok ? c.amount : amount; };

  const hold = new Map((db.prepare(
    `SELECT l.platform_id pid, SUM(l.gross * (julianday(COALESCE(p.received_on, p.due_on)) - julianday(l.sold_on))) / SUM(l.gross) d
     FROM sales_lines l JOIN payouts p ON p.report_id = l.report_id JOIN sales_reports r ON r.id = l.report_id AND r.status = 'confirmat'
     WHERE l.event_id = ? AND l.sold_on IS NOT NULL AND COALESCE(p.received_on, p.due_on) IS NOT NULL GROUP BY l.platform_id`,
  ).all(e.id) as { pid: string; d: number }[]).map((r) => [r.pid, Math.round(r.d)]));
  const channels: ChannelCash[] = rep.platforms.map((p) => {
    const own = kinds.get(p.platformId) === "proprie";
    const outstanding = r2(plans.filter((x) => x.platform_id === p.platformId && x.financer === "organizator" && x.status !== "anulat")
      .reduce((a, x) => a + x.total - x.schedule.filter((s) => s.paid_on).reduce((b, s) => b + s.amount, 0), 0));
    const collected = p.gross - outstanding;
    const c = contracts[p.platformId];
    const pct = c?.procent ?? (p.gross ? (p.commission / p.gross) * 100 : 0);
    const commission = r2((collected * pct) / 100);
    const owed = r2(collected - commission);
    const d = dec.platforms.find((x) => x.platformId === p.platformId);
    const received = own ? owed : r2((d ? ron(d.received ?? 0, d.currency) : 0) + (c?.avans ?? 0));
    const pending = dec.payouts.filter((x) => x.platformId === p.platformId && x.received == null && x.dueOn).map((x) => x.dueOn!).sort();
    const days = c?.plata_zile;
    if (!own && days == null) missingTerms.push(p.name);
    const final = iso(at(eventDay) + (days ?? 7) * DAY);
    return {
      platformId: p.platformId, name: p.name, color: p.color, own, gross: p.gross, outstanding, commission, owed, received, holdDays: own ? 0 : hold.get(p.platformId) ?? null,
      atPlatform: own ? 0 : r2(Math.max(0, owed - received)),
      nextPayout: own ? null : pending[0] ?? final,
      payoutRule: own ? t("bani direct la tine", "paid straight to you") : days == null ? t("termen de plată necunoscut (presupunem 7 zile după eveniment)", "payout terms unknown (we assume 7 days after the event)") : days === 0 ? t("în ziua evenimentului", "on the event day") : t(`${days} zile după eveniment${c?.avans ? `, avans ${money(Math.round(c.avans))}` : ""}`, `${days} days after the event${c?.avans ? `, ${money(Math.round(c.avans))} advance` : ""}`),
    };
  });

  const sold = r2(rep.totals.gross);
  const outstanding = rt.outstanding;
  const collected = r2(sold - outstanding);
  const commission = r2(channels.reduce((a, c) => a + c.commission, 0));
  const atPlatform = r2(channels.reduce((a, c) => a + c.atPlatform, 0));
  const inBank = r2(channels.reduce((a, c) => a + c.received, 0));
  const taxesPaid = r2((db.prepare(
    `SELECT COALESCE(SUM(p.amount),0) s FROM payments p JOIN filings f ON f.id = p.filing_id WHERE f.event_id = ? AND p.status IN ('autorizata','executata')`,
  ).get(e.id) as { s: number }).s);
  const taxesDue = r2(Math.max(0, rep.dueTotal - taxesPaid));
  const refundReserve = r2((collected * (m.rezerva_retur ?? 0)) / 100);
  const b = budgetOf(e);
  const costsDue = r2(b.costuri.filter((x) => !x.platit).reduce((a, x) => a + x.suma, 0));
  const artistDue = r2(Math.max(0, artistPay(b.deal, sold - commission - rep.dueTotal) - b.deal.avans));
  const setAside = r2(taxesDue + refundReserve + costsDue + artistDue);
  const free = r2(inBank - setAside);

  // Prognoza: intrări (viramente programate, decontul final, rate de încasat) și ieșiri (taxe la termen), pe săptămâni.
  const events: { day: string; amount: number; label: string }[] = [];
  for (const c of channels) {
    if (c.own) continue;
    const sched = dec.payouts.filter((x) => x.platformId === c.platformId && x.received == null && x.dueOn && x.expected != null);
    let left = c.atPlatform;
    for (const x of sched) { const a = Math.min(left, ron(x.expected!, x.currency)); if (a > 0) { events.push({ day: x.dueOn!, amount: a, label: `${c.name} ${x.period ? periodText(x.period) : ""}`.trim() }); left -= a; } }
    if (left > 0.5) events.push({ day: iso(at(eventDay) + (contracts[c.platformId]?.plata_zile ?? 7) * DAY), amount: left, label: t(`${c.name}, decont final`, `${c.name}, final settlement`) });
  }
  // Ratele proprii trec prin platformă; contăm doar ce se plătește până la decontul final, ajustat cu rata de neplată observată.
  const payRate = rt.plans ? 1 - rt.defaulted / rt.plans : 1;
  for (const u of rt.upcoming) events.push({ day: iso(Math.max(at(u.due), at(eventDay) + 7 * DAY)), amount: u.amount * payRate, label: t("rate de la cumpărători", "buyer instalments") });
  // Costurile încă neplătite din Buget (la eveniment) și restul de plată către artist (a doua zi după eveniment).
  if (costsDue > 0) events.push({ day: eventDay, amount: -costsDue, label: t("costuri de plătit (Buget)", "costs to pay (Budget)") });
  if (artistDue > 0) events.push({ day: iso(at(eventDay) + DAY), amount: -artistDue, label: t("rest de plată artist", "artist balance") });
  for (const l of rep.lines) {
    if (!l.ok || !l.amount) continue;
    const d = deadlineFor(l.id, e, now);
    events.push({ day: d.ok ? d.date : iso(at(eventDay) + 25 * DAY), amount: -l.amount, label: l.label });
  }
  const start = at(now) - ((new Date(now).getUTCDay() + 6) % 7) * DAY;
  const last = Math.max(at(eventDay) + 45 * DAY, ...events.map((x) => at(x.day)));
  const flow: CashFlowWeek[] = [];
  let bal = free + setAside; // contul de azi
  for (let w = start; w <= last; w += 7 * DAY) {
    const inWeek = events.filter((x) => at(x.day) >= w && at(x.day) < w + 7 * DAY || (w === start && at(x.day) < w));
    const inflow = inWeek.filter((x) => x.amount > 0).reduce((a, x) => a + x.amount, 0);
    const outflow = -inWeek.filter((x) => x.amount < 0).reduce((a, x) => a + x.amount, 0);
    bal += inflow - outflow;
    flow.push({ week: iso(w), inflow: r2(inflow), outflow: r2(outflow), balance: r2(bal), items: inWeek.map((x) => `${x.label} ${x.amount > 0 ? "+" : "−"}${Math.round(Math.abs(x.amount))}`) });
  }
  const minW = flow.reduce<CashFlowWeek | null>((a, f) => (!a || f.balance < a.balance ? f : a), null);
  return {
    sold, collected, outstanding, commission, atPlatform, inBank, taxesDue, taxesPaid, refundReserve, setAside, free, costsDue, artistDue,
    channels, rates: rt, flow, minBalance: minW ? { week: minW.week, balance: minW.balance } : null, missingTerms, taxGaps: rep.gaps,
  };
}
