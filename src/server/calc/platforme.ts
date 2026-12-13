import { getDb } from "../db.ts";
import { listEvents } from "../events.ts";
import { decont } from "./decont.ts";
import { cash } from "./bani.ts";
import { convert } from "../fx.ts";

// Platformele, comparate pe tot portofoliul: ce vede doar cine stă deasupra tuturor. Cât vinde fiecare, cât reține de fapt
// față de contract, cât ține banii și cât de des întârzie. Sumele sunt în lei (cursul BNR de azi pentru alte monede).

export type PlatformScore = {
  id: string; name: string; color: string | null; events: number;
  tickets: number; gross: number; share: number; avgPrice: number;
  retainedPct: number | null; contractPct: number | null; overcharged: number; overchargeEvents: number;
  holdDays: number | null; latePayouts: number; lateAmount: number; atPlatform: number;
  last30: number; prev30: number;
};

const ron = (amount: number, cur: string, day: string) => { const c = convert(amount, cur, "RON", day); return c.ok ? c.amount : 0; };

export function platformScores(now: string, ownerId: number): { rows: PlatformScore[]; best: { hold?: PlatformScore; cheapest?: PlatformScore; growing?: PlatformScore } } {
  const db = getDb();
  const by = new Map<string, PlatformScore>();
  const get = (id: string, name: string, color: string | null) => {
    let r = by.get(id);
    if (!r) by.set(id, (r = { id, name, color, events: 0, tickets: 0, gross: 0, share: 0, avgPrice: 0, retainedPct: null, contractPct: null, overcharged: 0, overchargeEvents: 0, holdDays: null, latePayouts: 0, lateAmount: 0, atPlatform: 0, last30: 0, prev30: 0 }));
    return r;
  };

  const sales = db.prepare(
    `SELECT l.platform_id id, p.name, p.color, l.currency cur, COUNT(DISTINCT l.event_id) ev, SUM(l.tickets) t, SUM(l.gross) g,
       SUM(CASE WHEN l.sold_on > date(?, '-30 days') THEN l.tickets ELSE 0 END) l30,
       SUM(CASE WHEN l.sold_on > date(?, '-60 days') AND l.sold_on <= date(?, '-30 days') THEN l.tickets ELSE 0 END) p30
     FROM sales_lines l JOIN sales_reports r ON r.id = l.report_id AND r.status = 'confirmat' JOIN platforms p ON p.id = l.platform_id
       JOIN events e ON e.id = l.event_id AND e.owner_id = ?
     GROUP BY l.platform_id, l.currency`,
  ).all(now, now, now, ownerId) as { id: string; name: string; color: string | null; cur: string; ev: number; t: number; g: number; l30: number; p30: number }[];
  for (const s of sales) {
    const r = get(s.id, s.name, s.color);
    r.events = Math.max(r.events, s.ev); r.tickets += s.t; r.gross += ron(s.g, s.cur, now); r.last30 += s.l30; r.prev30 += s.p30;
  }

  // Comision real față de contract și zilele de ținere, ponderate cu încasările.
  const w = new Map<string, { ret: number; g: number; con: number; cg: number; hold: number; hg: number }>();
  const acc = (id: string) => { let x = w.get(id); if (!x) w.set(id, (x = { ret: 0, g: 0, con: 0, cg: 0, hold: 0, hg: 0 })); return x; };
  for (const e of listEvents(ownerId)) {
    for (const p of decont(e).platforms) {
      if (!p.gross) continue;
      const r = get(p.platformId, p.name, p.color), x = acc(p.platformId);
      const g = ron(p.gross, p.currency, now);
      x.ret += ron(p.retained, p.currency, now); x.g += g;
      if (p.contract) { x.con += p.contract.procent * g; x.cg += g; }
      if (p.status === "diferenta" && p.diff < 0) { r.overcharged += ron(-p.diff, p.currency, now); r.overchargeEvents++; }
    }
    if (e.starts_at.slice(0, 10) >= now || Date.parse(now) - Date.parse(e.starts_at) < 90 * 86400000) {
      for (const ch of cash(e, now).channels) {
        if (ch.own) continue;
        const r = get(ch.platformId, ch.name, ch.color), x = acc(ch.platformId);
        r.atPlatform += ch.atPlatform;
        if (ch.holdDays != null && ch.gross) { x.hold += ch.holdDays * ch.gross; x.hg += ch.gross; }
      }
    }
  }
  const late = db.prepare("SELECT p.platform_id id, COUNT(*) n, SUM(p.amount) a, p.currency cur FROM payouts p JOIN events e ON e.id = p.event_id AND e.owner_id = ? WHERE p.received_on IS NULL AND p.due_on < ? GROUP BY p.platform_id, p.currency").all(ownerId, now) as { id: string; n: number; a: number; cur: string }[];
  for (const l of late) { const r = by.get(l.id); if (r) { r.latePayouts += l.n; r.lateAmount += ron(l.a, l.cur, now); } }

  const total = [...by.values()].reduce((a, r) => a + r.gross, 0);
  for (const r of by.values()) {
    const x = w.get(r.id);
    r.share = total ? r.gross / total : 0;
    r.avgPrice = r.tickets ? r.gross / r.tickets : 0;
    if (x?.g) r.retainedPct = (x.ret / x.g) * 100;
    if (x?.cg) r.contractPct = x.con / x.cg;
    if (x?.hg) r.holdDays = Math.round(x.hold / x.hg);
  }
  const rows = [...by.values()].filter((r) => r.tickets > 0).sort((a, b) => b.gross - a.gross);
  const min = <T,>(xs: T[], f: (x: T) => number | null) => xs.filter((x) => f(x) != null).sort((a, b) => f(a)! - f(b)!)[0];
  return {
    rows,
    best: {
      hold: min(rows, (r) => r.holdDays),
      cheapest: min(rows, (r) => r.retainedPct),
      growing: rows.filter((r) => r.prev30 > 20).sort((a, b) => b.last30 / b.prev30 - a.last30 / a.prev30)[0],
    },
  };
}
