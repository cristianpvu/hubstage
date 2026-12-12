import { getDb } from "../db.ts";
import type { EventRow } from "../events.ts";
import { eventCurrency, metaOf, payoutCurrency } from "./sales.ts";
import { convert, type Rate } from "../fx.ts";
import { today } from "../legal/rules.ts";
import { addTo, type Money } from "../../money.ts";

// Decontul: ce trebuia să primească organizatorul de la fiecare platformă (brut minus comisionul din contract) față de
// ce a primit. Comisionul din contract e un termen comercial al evenimentului (events.meta.contracts), nu o regulă
// legală; dacă lipsește, platforma apare cu golul, nu cu un comision presupus.
//
// Monede: fiecare virament are moneda lui (a contractului cu platforma). Vânzările din raportul viramentului se
// compară în moneda viramentului; dacă sunt în altă monedă, se convertesc la cursul BNR din ziua viramentului
// (sau a scadenței), iar cursul folosit apare lângă cifră. Totalurile pe platformă sunt în moneda platformei;
// „de recuperat” se dă pe monede (toRecoverBy) și, pentru cifra mare, în moneda evenimentului (toRecover).

const round2 = (n: number) => Math.round(n * 100) / 100;

export type PayoutRow = {
  id: number; platformId: string; reportId: number | null; file: string | null; reportReceived: string | null;
  reference: string | null; period: string | null; dueOn: string | null; receivedOn: string | null;
  gross: number; retained: number; contractPct: number | null; expected: number | null; received: number | null; diff: number | null;
  /** Moneda viramentului: în ea sunt gross, retained, expected, received și diff. */
  currency: string;
  /** Cursurile cu care vânzările (în altă monedă) au fost aduse în moneda viramentului. */
  rates: Rate[];
  /** Vânzări care n-au putut fi convertite (lipsește cursul): gross/retained nu le includ. */
  fxGap: string | null;
};

export type PlatformDecont = {
  platformId: string; name: string; color: string | null; contract: { procent: number; ref?: string; email?: string } | null;
  gross: number; retained: number; retainedPct: number; expected: number | null; received: number | null; pending: number;
  diff: number; status: "corect" | "diferenta" | "asteptat" | "fara_contract";
  worst?: PayoutRow;
  /** Moneda platformei (a contractului); toate sumele de mai sus sunt în ea. */
  currency: string;
};

export type Decont = {
  platforms: PlatformDecont[]; payouts: PayoutRow[];
  /** De recuperat, în moneda evenimentului (convertit la cursul de azi, dacă e cazul). */
  toRecover: number;
  /** De recuperat pe monede, exact cum trebuie cerut fiecărei platforme. */
  toRecoverBy: Money;
  currency: string;
  diffs: number; ok: number; waiting: number;
};

export function decont(e: EventRow): Decont {
  const contracts = metaOf(e).contracts ?? {};
  const db = getDb();
  const raw = db
    .prepare(
      `SELECT p.id, p.platform_id, p.report_id, r.file_path, r.received_at, p.reference, p.period, p.due_on, p.received_on, p.amount, p.currency
       FROM payouts p LEFT JOIN sales_reports r ON r.id = p.report_id
       WHERE p.event_id = ? ORDER BY COALESCE(p.received_on, p.due_on) DESC, p.id DESC`,
    )
    .all(e.id) as {
      id: number; platform_id: string; report_id: number | null; file_path: string | null; received_at: string | null; reference: string | null;
      period: string | null; due_on: string | null; received_on: string | null; amount: number | null; currency: string;
    }[];
  const linesOf = db.prepare(
    "SELECT currency, SUM(gross) gross, SUM(COALESCE(commission, 0)) retained FROM sales_lines WHERE report_id = ? GROUP BY currency",
  );

  const payouts: PayoutRow[] = raw.map((p) => {
    const cur = p.currency;
    const day = p.received_on ?? p.due_on ?? today();
    let gross = 0, retained = 0, fxGap: string | null = null;
    const rates: Rate[] = [];
    const sums = p.report_id ? (linesOf.all(p.report_id) as { currency: string; gross: number; retained: number }[]) : [];
    for (const s of sums) {
      if (s.currency === cur) { gross += s.gross; retained += s.retained; continue; }
      const g = convert(s.gross, s.currency, cur, day);
      const c = convert(s.retained, s.currency, cur, day);
      if (!g.ok || !c.ok) { fxGap = !g.ok ? g.gap : (c as { gap: string }).gap; continue; }
      gross += g.amount; retained += c.amount;
      for (const r of g.rates) if (!rates.some((x) => x.currency === r.currency && x.day === r.day)) rates.push(r);
    }
    gross = round2(gross); retained = round2(retained);
    const pct = contracts[p.platform_id]?.procent ?? null;
    const expected = pct == null || fxGap ? null : round2(gross - (gross * pct) / 100);
    const received = p.received_on ? p.amount : null;
    const diff = expected != null && received != null ? round2(received - expected) : null;
    return {
      id: p.id, platformId: p.platform_id, reportId: p.report_id, file: p.file_path, reportReceived: p.received_at, reference: p.reference,
      period: p.period, dueOn: p.due_on, receivedOn: p.received_on, gross, retained, contractPct: pct,
      expected, received, diff, currency: cur, rates, fxGap,
    };
  });

  const plats = getDb().prepare("SELECT id, name, color FROM platforms").all() as { id: string; name: string; color: string | null }[];
  const ids = [...new Set(payouts.map((p) => p.platformId))];
  // Totalurile unei platforme sunt în moneda ei; un virament într-o altă monedă (rar: contract schimbat) e adus în
  // moneda platformei la cursul din ziua lui, ca să nu se adune monede diferite.
  const inPlatform = (p: PayoutRow, to: string, v: number | null) => {
    if (v == null || p.currency === to) return v;
    const c = convert(v, p.currency, to, p.receivedOn ?? p.dueOn ?? today());
    return c.ok ? c.amount : null;
  };
  const platforms: PlatformDecont[] = ids.map((pid) => {
    const cur = payoutCurrency(e, pid);
    const ps = payouts.filter((p) => p.platformId === pid).map((p) => p.currency === cur ? p : {
      ...p, gross: inPlatform(p, cur, p.gross) ?? 0, retained: inPlatform(p, cur, p.retained) ?? 0,
      expected: inPlatform(p, cur, p.expected), received: inPlatform(p, cur, p.received), diff: inPlatform(p, cur, p.diff),
    });
    const pl = plats.find((x) => x.id === pid)!;
    const gross = ps.reduce((a, p) => a + p.gross, 0);
    const retained = round2(ps.reduce((a, p) => a + p.retained, 0));
    const contract = contracts[pid] ?? null;
    const expected = contract ? round2(ps.reduce((a, p) => a + (p.expected ?? 0), 0)) : null;
    const got = ps.filter((p) => p.received != null);
    const received = got.length ? round2(got.reduce((a, p) => a + (p.received ?? 0), 0)) : null;
    const diff = round2(ps.reduce((a, p) => a + (p.diff ?? 0), 0));
    const pending = ps.filter((p) => p.received == null).length;
    const status: PlatformDecont["status"] = !contract ? "fara_contract" : diff < -0.5 ? "diferenta" : pending === ps.length ? "asteptat" : "corect";
    const worst = ps.filter((p) => (p.diff ?? 0) < 0).sort((a, b) => (a.diff ?? 0) - (b.diff ?? 0))[0];
    return {
      platformId: pid, name: pl.name, color: pl.color, contract, gross, retained, retainedPct: gross ? (retained / gross) * 100 : 0,
      expected, received, pending, diff, status, worst: worst && payouts.find((p) => p.id === worst.id), currency: cur,
    };
  }).sort((a, b) => b.gross - a.gross);

  const base = eventCurrency(e);
  const toRecoverBy: Money = {};
  // Doar diferențele reale (status „diferenta”, peste 0,50); rotunjirile de bani nu se cer înapoi.
  for (const p of platforms) if (p.status === "diferenta") addTo(toRecoverBy, p.currency, -p.diff);
  const toRecover = round2(Object.entries(toRecoverBy).reduce((a, [c, v]) => {
    if (c === base) return a + v;
    const k = convert(v, c, base, today());
    return a + (k.ok ? k.amount : 0);
  }, 0));
  return {
    platforms, payouts, toRecover, toRecoverBy, currency: base,
    diffs: platforms.filter((p) => p.status === "diferenta").length,
    ok: platforms.filter((p) => p.status === "corect").length,
    waiting: platforms.filter((p) => p.status === "asteptat").length,
  };
}
