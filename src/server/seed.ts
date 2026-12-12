import { readFileSync } from "node:fs";
import path from "node:path";
import { tx } from "./db.ts";
import { seedDemo } from "./demo.ts";

// Încarcă registrul de surse, regulile și avizele din data/legal/*.json, plus evenimentul demo.
// Se poate rula oricând: o regulă deja verificată sau propusă NU e suprascrisă (doar eticheta și nota se actualizează),
// ca reîncărcarea fișierelor să nu șteargă munca de verificare.

const read = (f: string) => JSON.parse(readFileSync(path.resolve("data/legal", f), "utf8"));

export function seed() {
  const sources = read("sources.json") as Record<string, unknown>[];
  const { rules } = read("rules.json") as { rules: Record<string, unknown>[] };
  const { permits } = read("permits.json") as { permits: Record<string, unknown>[] };

  tx((db) => {
    const src = db.prepare(
      `INSERT INTO legal_sources (id, title, kind, issuer, adapter, locator, official_url, topics, check_every_h)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET title = excluded.title, kind = excluded.kind, issuer = excluded.issuer,
         adapter = excluded.adapter, locator = excluded.locator, topics = excluded.topics, check_every_h = excluded.check_every_h,
         official_url = COALESCE(legal_sources.official_url, excluded.official_url)`,
    );
    for (const s of sources) {
      src.run(String(s.id), String(s.title), String(s.kind), (s.issuer as string) ?? null, String(s.adapter),
        JSON.stringify(s.locator), (s.official_url as string) ?? null, JSON.stringify(s.topics ?? []), Number(s.check_every_h ?? 24));
    }

    const rule = db.prepare(
      `INSERT INTO rules (id, domain, label, kind, value, applies_when, source_id, source_ref, note)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET label = excluded.label, note = excluded.note, domain = excluded.domain,
         kind = CASE WHEN rules.status = 'verificat' THEN rules.kind ELSE excluded.kind END,
         value = CASE WHEN rules.status = 'neverificat' THEN excluded.value ELSE rules.value END,
         source_id = CASE WHEN rules.status = 'neverificat' THEN excluded.source_id ELSE rules.source_id END,
         source_ref = CASE WHEN rules.status = 'neverificat' THEN excluded.source_ref ELSE rules.source_ref END`,
    );
    for (const r of rules) {
      rule.run(String(r.id), String(r.domain), String(r.label), String(r.kind), r.value == null ? null : JSON.stringify(r.value),
        JSON.stringify(r.applies_when ?? {}), (r.source_id as string) ?? null, (r.source_ref as string) ?? null, (r.note as string) ?? null);
    }

    const permit = db.prepare(
      `INSERT INTO permit_types (id, name, authority, rule_id, depends_on, documents) VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET name = excluded.name, authority = excluded.authority, rule_id = excluded.rule_id,
         depends_on = excluded.depends_on, documents = excluded.documents`,
    );
    for (const p of permits) {
      permit.run(String(p.id), String(p.name), String(p.authority), (p.rule_id as string) ?? null,
        JSON.stringify(p.depends_on ?? []), JSON.stringify(p.documents ?? []));
    }

    seedDemo(db);
  });
}
