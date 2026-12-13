import { getDb } from "../db.ts";

// Comparații pe perioade: o perioadă aleasă față de perioada anterioară de aceeași lungime (sau față de alta, dată
// explicit). Pe un eveniment sau pe mai multe. Doar rapoarte confirmate, sume în lei (rândurile în valută le lasă
// deoparte, cu numărul lor, ca să nu adunăm monede diferite).

const DAY = 86400000;
const iso = (t: number) => new Date(t).toISOString().slice(0, 10);
const CONFIRMED = "JOIN sales_reports r ON r.id = l.report_id AND r.status = 'confirmat'";

export type Period = { from: string; to: string };
export type PeriodStats = {
  period: Period; days: number; gross: number; tickets: number; avgPrice: number; perDay: number;
  best: { day: string; gross: number } | null; activeDays: number; foreignLines: number;
  byPlatform: Record<string, { name: string; gross: number; tickets: number }>;
  byCategory: Record<string, { gross: number; tickets: number }>;
  byEvent: Record<string, { gross: number; tickets: number }>;
};

/** Perioada după nume: 7/30 de zile până azi, luna curentă, sau un interval explicit. */
export function periodOf(kind: string, now: string, from?: string, to?: string): Period {
  if (kind === "custom" && from && to && /^\d{4}-\d{2}-\d{2}$/.test(from) && /^\d{4}-\d{2}-\d{2}$/.test(to)) return from <= to ? { from, to } : { from: to, to: from };
  if (kind === "luna") return { from: `${now.slice(0, 7)}-01`, to: now };
  const n = kind === "30" ? 30 : kind === "90" ? 90 : 7;
  return { from: iso(Date.parse(now) - (n - 1) * DAY), to: now };
}

/** Perioada anterioară de aceeași lungime, lipită de cea dată. */
export function previous(p: Period): Period {
  const len = Math.round((Date.parse(p.to) - Date.parse(p.from)) / DAY) + 1;
  return { from: iso(Date.parse(p.from) - len * DAY), to: iso(Date.parse(p.from) - DAY) };
}

export function stats(eventIds: string[], p: Period): PeriodStats {
  const days = Math.round((Date.parse(p.to) - Date.parse(p.from)) / DAY) + 1;
  const out: PeriodStats = { period: p, days, gross: 0, tickets: 0, avgPrice: 0, perDay: 0, best: null, activeDays: 0, foreignLines: 0, byPlatform: {}, byCategory: {}, byEvent: {} };
  if (!eventIds.length) return out;
  const rows = getDb().prepare(
    `SELECT l.event_id ev, l.platform_id pid, pl.name pname, COALESCE(l.category, '—') cat, l.sold_on day, l.currency cur, SUM(l.gross) g, SUM(l.tickets) t, COUNT(*) n
     FROM sales_lines l ${CONFIRMED} JOIN platforms pl ON pl.id = l.platform_id
     WHERE l.event_id IN (${eventIds.map(() => "?").join(",")}) AND l.sold_on BETWEEN ? AND ?
     GROUP BY ev, pid, cat, day, cur`,
  ).all(...eventIds, p.from, p.to) as { ev: string; pid: string; pname: string; cat: string; day: string; cur: string; g: number; t: number; n: number }[];
  const perDay = new Map<string, number>();
  for (const r of rows) {
    if (r.cur !== "RON") { out.foreignLines += r.n; out.tickets += r.t; continue; }
    out.gross += r.g; out.tickets += r.t;
    const pp = (out.byPlatform[r.pid] ??= { name: r.pname, gross: 0, tickets: 0 }); pp.gross += r.g; pp.tickets += r.t;
    const c = (out.byCategory[r.cat] ??= { gross: 0, tickets: 0 }); c.gross += r.g; c.tickets += r.t;
    const e = (out.byEvent[r.ev] ??= { gross: 0, tickets: 0 }); e.gross += r.g; e.tickets += r.t;
    perDay.set(r.day, (perDay.get(r.day) ?? 0) + r.g);
  }
  out.activeDays = perDay.size;
  out.avgPrice = out.tickets ? out.gross / out.tickets : 0;
  out.perDay = out.gross / days;
  for (const [day, g] of perDay) if (!out.best || g > out.best.gross) out.best = { day, gross: g };
  return out;
}

/** Diferența procentuală, sau null dacă perioada de comparat e goală. */
export const delta = (now: number, before: number) => (before ? ((now - before) / before) * 100 : null);
