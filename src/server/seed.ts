import { readFileSync } from "node:fs";
import path from "node:path";
import { tx } from "./db.ts";
import { seedDemo } from "./demo.ts";
import { venuesFile, zoneCapacities } from "./venues.ts";
import { importSnapshot } from "./legal/snapshot.ts";
import { seedPacks } from "./legal/jurisdictions.ts";

// Încarcă registrul de surse, regulile și avizele din data/legal/*.json, plus evenimentul demo.
// Se poate rula oricând: o regulă deja verificată sau propusă NU e suprascrisă (doar eticheta și nota se actualizează),
// ca reîncărcarea fișierelor să nu șteargă munca de verificare.

const read = (f: string) => JSON.parse(readFileSync(path.resolve("data/legal", f), "utf8"));

/**
 * Schema, sursele și regulile legale, sălile, platformele din catalog. Evenimentele demo fără cont (`demo: true`) sunt
 * doar pentru teste: în aplicație, datele demo stau în contul demo (scripts/seed.ts).
 */
export function seed(opts: { demo?: boolean } = {}) {
  const sources = read("sources.json") as Record<string, unknown>[];
  const { rules, retrase = [] } = read("rules.json") as { rules: Record<string, unknown>[]; retrase?: string[] };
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
      `INSERT INTO rules (id, domain, label, kind, value, applies_when, source_id, source_ref, note, presentation)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET label = excluded.label, note = excluded.note, domain = excluded.domain,
         presentation = COALESCE(excluded.presentation, rules.presentation),
         kind = CASE WHEN rules.status = 'verificat' THEN rules.kind ELSE excluded.kind END,
         value = CASE WHEN rules.status <> 'verificat' THEN excluded.value ELSE rules.value END,
         source_id = CASE WHEN rules.status <> 'verificat' THEN excluded.source_id ELSE rules.source_id END,
         source_ref = CASE WHEN rules.status <> 'verificat' THEN excluded.source_ref ELSE rules.source_ref END`,
    );
    for (const r of rules) {
      rule.run(String(r.id), String(r.domain), String(r.label), String(r.kind), r.value == null ? null : JSON.stringify(r.value),
        JSON.stringify(r.applies_when ?? {}), (r.source_id as string) ?? null, (r.source_ref as string) ?? null, (r.note as string) ?? null,
        r.presentation ? JSON.stringify(r.presentation) : null);
    }

    // Reguli înlocuite (ex. UCMR-ADA împărțită pe spectacol / festival): ies din registru și din calcule.
    for (const id of retrase) {
      db.prepare("DELETE FROM rule_events WHERE rule_id = ?").run(id);
      db.prepare("UPDATE permit_types SET rule_id = NULL WHERE rule_id = ?").run(id);
      db.prepare("DELETE FROM rules WHERE id = ?").run(id);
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

    const venue = db.prepare(
      `INSERT INTO venues (id, name, city, capacity, layout) VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET name = excluded.name, city = excluded.city, capacity = excluded.capacity, layout = excluded.layout`,
    );
    for (const v of venuesFile()) {
      venue.run(v.id, v.name, v.city, zoneCapacities(v.zones).reduce((a, z) => a + z.capacity, 0), JSON.stringify(v.zones));
    }

    // Pachetele de jurisdicție (alte țări, UE, artiștii străini): surse oficiale și obligații, toate neverificate.
    seedPacks(db);

    // Regulile deja verificate (înghețate în repo) intră doar dacă textul oficial e identic și conține citatul.
    importSnapshot(db);

    // Platformele din catalog (fără proprietar): le vede orice cont.
    const p = db.prepare("INSERT OR IGNORE INTO platforms (id, name, color) VALUES (?, ?, ?)");
    for (const [id, name, color] of [["iabilet", "iaBilet", null], ["eventim", "Eventim", "#7CC8FF"], ["entertix", "Entertix", "#FFB86B"], ["roticket", "Roticket", "#5FE0B5"]]) p.run(id, name, color);
    if (opts.demo) seedDemo(db);
  });
}
