import { getDb } from "../db.ts";

// Jurnalul „Ce s-a schimbat”: fiecare eveniment juridic relevant, scris pentru un om (organizator sau echipă).
export type ChangeKind =
  | "text_schimbat" | "modificare_neconsolidata" | "sursa_noua" | "regula_noua"
  | "regula_verificata" | "regula_scoasa" | "sincronizare_suspecta" | "eroare"
  | "gol_acoperire" | "gol_inchis";

export function recordChange(kind: ChangeKind, summary: string, opts: { sourceId?: string; ruleId?: string; detail?: unknown } = {}) {
  getDb().prepare("INSERT INTO legal_changes (kind, source_id, rule_id, summary, detail) VALUES (?, ?, ?, ?, ?)")
    .run(kind, opts.sourceId ?? null, opts.ruleId ?? null, summary, opts.detail === undefined ? null : JSON.stringify(opts.detail));
}

export type ChangeRow = { id: number; at: string; kind: ChangeKind; source_id: string | null; rule_id: string | null; summary: string; detail: string | null };

export function recentChanges(limit = 30): ChangeRow[] {
  return getDb().prepare("SELECT * FROM legal_changes ORDER BY id DESC LIMIT ?").all(limit) as ChangeRow[];
}
