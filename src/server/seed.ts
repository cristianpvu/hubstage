import { readFileSync } from "node:fs";
import path from "node:path";
import { getDb, tx } from "./db.ts";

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

/** Evenimentul demo din prototip (Best of Vienna). Date fictive, marcate ca atare în meta. */
function seedDemo(db: ReturnType<typeof getDb>) {
  const platforms = [
    ["iabilet", "iaBilet", null],
    ["eventim", "Eventim", "#7CC8FF"],
    ["entertix", "Entertix", "#FFB86B"],
    ["roticket", "Roticket", "#5FE0B5"],
  ];
  const p = db.prepare("INSERT OR IGNORE INTO platforms (id, name, color) VALUES (?, ?, ?)");
  for (const [id, name, color] of platforms) p.run(id, name, color);

  const events = [
    ["best-of-vienna", "Best of Vienna", "Sala Palatului", "București", "2026-12-16T19:30:00", 4000, "#7B5CFF", "concert", 0],
    ["jazz-in-the-park", "Jazz in the Park", "Parcul Etnografic", "Cluj-Napoca", "2027-06-26T18:00:00", 12000, "#12A877", "festival", 1],
    ["om-la-luna", "Om la Lună", "Teatrul Național", "Iași", "2027-02-14T19:00:00", 700, "#FF6B1A", "concert", 0],
  ] as const;
  const e = db.prepare(
    `INSERT OR IGNORE INTO events (id, name, venue, city, starts_at, capacity, accent, kind, outdoor, meta) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, '{"demo":true}')`,
  );
  for (const row of events) e.run(...row);

  const has = db.prepare("SELECT COUNT(*) n FROM sales_reports WHERE event_id = 'best-of-vienna'").get() as { n: number };
  if (has.n > 0) return;
  // Totalurile din prototip (Tablou): 3.112 bilete, 762.440 lei, pe patru platforme.
  const demo: [string, string, number, number, number, number][] = [
    ["iabilet", "pdf", 1284, 318720, 0.055, 0],
    ["eventim", "pdf", 902, 226300, 0.065, 0],
    ["entertix", "xls", 611, 141860, 0.072, 0],
    ["roticket", "captura", 315, 75560, 0.06, 0],
  ];
  const rep = db.prepare("INSERT INTO sales_reports (event_id, platform_id, source_kind, status, extraction) VALUES ('best-of-vienna', ?, ?, 'confirmat', '{\"demo\":true}')");
  const line = db.prepare("INSERT INTO sales_lines (report_id, event_id, platform_id, category, tickets, gross, commission) VALUES (?, 'best-of-vienna', ?, 'total', ?, ?, ?)");
  for (const [pl, kind, tickets, gross, rate] of demo) {
    const id = Number(rep.run(pl, kind).lastInsertRowid);
    line.run(id, pl, tickets, gross, Math.round(gross * rate * 100) / 100);
  }
}
