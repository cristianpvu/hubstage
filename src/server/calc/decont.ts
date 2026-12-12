import { getDb } from "../db.ts";
import type { EventRow } from "../events.ts";
import { metaOf } from "./sales.ts";

// Decontul: ce trebuia să primească organizatorul de la fiecare platformă (brut minus comisionul din contract) față de
// ce a primit. Comisionul din contract e un termen comercial al evenimentului (events.meta.contracts), nu o regulă
// legală; dacă lipsește, platforma apare cu golul, nu cu un comision presupus.

const round2 = (n: number) => Math.round(n * 100) / 100;

export type PayoutRow = {
  id: number; platformId: string; reportId: number | null; file: string | null; reportReceived: string | null;
  reference: string | null; period: string | null; dueOn: string | null; receivedOn: string | null;
  gross: number; retained: number; contractPct: number | null; expected: number | null; received: number | null; diff: number | null;
};

export type PlatformDecont = {
  platformId: string; name: string; color: string | null; contract: { procent: number; ref?: string; email?: string } | null;
  gross: number; retained: number; retainedPct: number; expected: number | null; received: number | null; pending: number;
  diff: number; status: "corect" | "diferenta" | "asteptat" | "fara_contract";
  worst?: PayoutRow;
};

export type Decont = { platforms: PlatformDecont[]; payouts: PayoutRow[]; toRecover: number; diffs: number; ok: number; waiting: number };

export function decont(e: EventRow): Decont {
  const contracts = metaOf(e).contracts ?? {};
  const raw = getDb()
    .prepare(
      `SELECT p.id, p.platform_id, p.report_id, r.file_path, r.received_at, p.reference, p.period, p.due_on, p.received_on, p.amount,
              COALESCE(SUM(l.gross),0) gross, COALESCE(SUM(l.commission),0) retained
       FROM payouts p LEFT JOIN sales_reports r ON r.id = p.report_id LEFT JOIN sales_lines l ON l.report_id = p.report_id
       WHERE p.event_id = ? GROUP BY p.id ORDER BY COALESCE(p.received_on, p.due_on) DESC`,
    )
    .all(e.id) as {
      id: number; platform_id: string; report_id: number | null; file_path: string | null; received_at: string | null; reference: string | null;
      period: string | null; due_on: string | null; received_on: string | null; amount: number | null; gross: number; retained: number;
    }[];

  const payouts: PayoutRow[] = raw.map((p) => {
    const pct = contracts[p.platform_id]?.procent ?? null;
    const expected = pct == null ? null : round2(p.gross - (p.gross * pct) / 100);
    const received = p.received_on ? p.amount : null;
    const diff = expected != null && received != null ? round2(received - expected) : null;
    return {
      id: p.id, platformId: p.platform_id, reportId: p.report_id, file: p.file_path, reportReceived: p.received_at, reference: p.reference,
      period: p.period, dueOn: p.due_on, receivedOn: p.received_on, gross: p.gross, retained: p.retained, contractPct: pct,
      expected, received, diff,
    };
  });

  const plats = getDb().prepare("SELECT id, name, color FROM platforms").all() as { id: string; name: string; color: string | null }[];
  const ids = [...new Set(payouts.map((p) => p.platformId))];
  const platforms: PlatformDecont[] = ids.map((pid) => {
    const ps = payouts.filter((p) => p.platformId === pid);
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
      expected, received, pending, diff, status, worst,
    };
  }).sort((a, b) => b.gross - a.gross);

  const toRecover = round2(-platforms.reduce((a, p) => a + Math.min(0, p.diff), 0));
  return {
    platforms, payouts, toRecover,
    diffs: platforms.filter((p) => p.status === "diferenta").length,
    ok: platforms.filter((p) => p.status === "corect").length,
    waiting: platforms.filter((p) => p.status === "asteptat").length,
  };
}
