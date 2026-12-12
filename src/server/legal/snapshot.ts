import { existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { getDb } from "../db.ts";
import { containsQuote } from "./text.ts";

// Starea verificată, înghețată în repo (data/legal/verificate.json): regulile confirmate de verificarea automată, cu
// citatul și amprenta (hash) textului oficial pe care au fost verificate. Așa o bază nouă sau un server nou pornește cu
// tot ce e deja verificat, fără să mai ardă citiri AI.
//
// Siguranța nu scade: la import, o regulă intră „verificat” doar dacă sursa are acum exact același text (același hash)
// și citatul apare literal în el; iar resolveRule() reface verificarea citatului la fiecare citire. Dacă legea s-a
// schimbat între timp, regula nu se importă și o preia verificarea automată (ciclul juridic).

const FILE = path.resolve("data/legal/verificate.json");

type Entry = {
  id: string; kind: string; value: unknown; applies_when: unknown; source_id: string; source_ref: string | null; quote: string;
  verified_by: string; verified_at: string; verification: unknown; source_hash: string;
};

export function exportSnapshot(): number {
  const rows = getDb().prepare(
    `SELECT r.id, r.kind, r.value, r.applies_when, r.source_id, r.source_ref, r.quote, r.verified_by, r.verified_at, r.verification,
       v.content_hash AS source_hash
     FROM rules r JOIN legal_source_versions v ON v.id = r.verified_on_version
     WHERE r.status = 'verificat' ORDER BY r.id`,
  ).all() as Record<string, string | null>[];
  const entries = rows.map((r) => ({
    ...r, value: JSON.parse(r.value ?? "null"), applies_when: JSON.parse(r.applies_when ?? "{}"), verification: JSON.parse(r.verification ?? "{}"),
  }));
  writeFileSync(FILE, `${JSON.stringify({ _citeste: "Generat de: npm run legal:snapshot. Nu edita de mână: o regulă se importă doar dacă textul sursei are același hash și conține citatul literal.", reguli: entries }, null, 2)}\n`);
  return entries.length;
}

/** Apelat din seed(): aduce regulile verificate din snapshot peste cele neverificate, doar când textul oficial e identic. */
export function importSnapshot(db: DatabaseSync): { imported: string[]; skipped: string[] } {
  const out = { imported: [] as string[], skipped: [] as string[] };
  if (!existsSync(FILE)) return out;
  const { reguli } = JSON.parse(readFileSync(FILE, "utf8")) as { reguli: Entry[] };
  for (const e of reguli) {
    const cur = db.prepare("SELECT status FROM rules WHERE id = ?").get(e.id) as { status: string } | undefined;
    if (!cur || cur.status === "verificat") continue;
    const v = db.prepare("SELECT id, text FROM legal_source_versions WHERE source_id = ? AND content_hash = ? AND is_current = 1").get(e.source_id, e.source_hash) as
      { id: number; text: string } | undefined;
    if (!v || !containsQuote(v.text, e.quote)) { out.skipped.push(e.id); continue; }
    db.prepare(
      `UPDATE rules SET status = 'verificat', kind = ?, value = ?, applies_when = ?, source_id = ?, source_ref = ?, quote = ?,
         verified_on_version = ?, verified_by = ?, verified_at = ?, verification = ?, updated_at = datetime('now') WHERE id = ?`,
    ).run(e.kind, JSON.stringify(e.value), JSON.stringify(e.applies_when), e.source_id, e.source_ref, e.quote, v.id, e.verified_by, e.verified_at,
      JSON.stringify({ ...(e.verification as object), importat_din: "data/legal/verificate.json" }), e.id);
    db.prepare("INSERT INTO rule_events (rule_id, actor, action, detail) VALUES (?, 'snapshot', 'verificat', ?)").run(e.id, "importat: același text oficial, citat regăsit literal");
    out.imported.push(e.id);
  }
  return out;
}
