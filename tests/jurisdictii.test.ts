import { test, before } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

const dir = mkdtempSync(path.join(tmpdir(), "hubstage-jur-"));
process.env.HUBSTAGE_DB = path.join(dir, "test.db");
process.env.HUBSTAGE_LEGAL_CYCLE = "off";

const { getDb } = await import("../src/server/db.ts");
const { seed } = await import("../src/server/seed.ts");
const { verifyRule } = await import("../src/server/legal/rules.ts");
const { computeDeclarations } = await import("../src/server/calc/declaratii.ts");
const { obligationsFor, prepareJurisdiction } = await import("../src/server/legal/jurisdictions.ts");
const { activeJurisdictions, jurisdictionSql, scopedJurisdictions } = await import("../src/server/legal/jurisdiction-scope.ts");
const { addEngagement, withholdings } = await import("../src/server/calc/artisti-straini.ts");
const { planFilings } = await import("../src/server/filings/plan.ts");

// Textul de test e inventat: verifică mecanismul (citat literal → valoare), nu o cotă reală.
const TEST_LAW = `Lege de test privind impozitul artiștilor
Articolul 1
(1) Pentru artiștii nerezidenți persoane fizice care prezintă certificatul de rezidență, cota de impozit este de 7%.
${"Text de umplutură pentru lungime. ".repeat(10)}`;

before(() => {
  seed({ demo: true });
  const db = getDb();
  db.prepare("INSERT INTO events (id, name, starts_at, meta, country) VALUES ('ev-ro', 'Concert RO', '2027-03-10T20:00:00', '{}', 'RO')").run();
  db.prepare("INSERT INTO events (id, name, starts_at, meta, country) VALUES ('ev-hu', 'Koncert HU', '2027-03-12T20:00:00', '{}', 'HU')").run();
  db.prepare("INSERT INTO platforms (id, name) VALUES ('tp', 'Test') ON CONFLICT DO NOTHING").run();
  // Cursul de test (cache-ul de cursuri e pe proces, deci îl punem înainte de orice conversie).
  db.prepare("INSERT OR REPLACE INTO fx_rates (day, currency, ron) VALUES ('2027-03-11', 'EUR', 5)").run();
  for (const id of ["ev-ro", "ev-hu"]) {
    const r = db.prepare("INSERT INTO sales_reports (event_id, platform_id, source_kind, received_at, status, extraction) VALUES (?, 'tp', 'xls', '2027-03-01', 'confirmat', '{}')").run(id);
    db.prepare("INSERT INTO sales_lines (report_id, event_id, platform_id, category, unit_price, tickets, gross, commission, sold_on, uncertain) VALUES (?, ?, 'tp', 'General', 100, 10, 1000, 50, '2027-03-01', '[]')").run(r.lastInsertRowid, id);
  }
});

test("pachetele: obligațiile țărilor intră neverificate, cu jurisdicția lor", () => {
  const db = getDb();
  const hu = db.prepare("SELECT status, jurisdiction, value, domain FROM rules WHERE id = 'hu.tva.bilete'").get() as { status: string; jurisdiction: string; value: string | null; domain: string };
  assert.equal(hu.jurisdiction, "HU");
  assert.equal(hu.status, "neverificat");
  assert.equal(hu.value, null);
  assert.equal(hu.domain, "international");
  const src = db.prepare("SELECT jurisdiction FROM legal_sources WHERE id = 'uk-feu'").get() as { jurisdiction: string };
  assert.equal(src.jurisdiction, "GB");
});

test("eveniment în România: declarațiile românești, nimic din pachetele străine", () => {
  const rep = computeDeclarations("ev-ro");
  assert.equal(rep.country, "RO");
  assert.ok(rep.lines.length > 0);
  assert.ok(rep.lines.every((l) => !l.id.includes(".")), "nicio obligație străină în declarații");
});

test("eveniment în Ungaria: fără taxe românești, cu obligațiile HU și UE în pregătire", async () => {
  const rep = computeDeclarations("ev-hu");
  assert.equal(rep.country, "HU");
  assert.equal(rep.lines.length, 0);
  const obs = obligationsFor("HU");
  assert.ok(obs.some((o) => o.id === "hu.tva.bilete" && o.jurisdiction === "HU"));
  assert.ok(obs.some((o) => o.jurisdiction === "EU"));
  assert.ok(obs.every((o) => !o.ok && /în pregătire/.test(o.gap ?? "")));
  const filings = await planFilings("ev-hu");
  assert.equal(filings.length, 0, "nicio depunere românească pentru un eveniment din Ungaria");
});

test("ciclul juridic: doar RO, până se cere o țară", () => {
  assert.deepEqual(activeJurisdictions(), []);
  assert.equal(jurisdictionSql("x"), "x IN ('RO')");
  const r = prepareJurisdiction("HU");
  assert.equal(r.started, false, "cu ciclul oprit cererea doar se programează");
  assert.deepEqual(scopedJurisdictions().sort(), ["EU", "HU", "RO"]);
  assert.equal(prepareJurisdiction("ZZ").started, false);
});

test("artiști străini: cota din regulă, gol până la verificare; rezidentul nu e nerezident", () => {
  addEngagement("ev-ro", { name: "Artist DE", country: "DE", kind: "persoana_fizica", fee: 1000, currency: "EUR", cert: true, paidOn: "2027-03-11" });
  addEngagement("ev-ro", { name: "Artist RO", country: "RO", kind: "persoana_fizica", fee: 500, currency: "RON", cert: false, paidOn: null });
  addEngagement("ev-ro", { name: "Firma UK", country: "GB", kind: "firma", fee: 800, currency: "EUR", cert: false, paidOn: null });
  const e = getDb().prepare("SELECT * FROM events WHERE id = 'ev-ro'").get() as Parameters<typeof withholdings>[0];
  let ws = withholdings(e, "2027-03-11");
  const de = ws.find((w) => w.eng.name === "Artist DE")!;
  assert.equal(de.ruleId, "ro.artisti-straini.pf");
  assert.equal(de.ok, false);
  assert.match(de.gap ?? "", /în pregătire/);
  assert.equal(ws.find((w) => w.eng.name === "Artist RO")!.applies, false);
  const uk = ws.find((w) => w.eng.name === "Firma UK")!;
  assert.equal(uk.ruleId, "ro.artisti-straini.fara-certificat", "fără certificat: regimul fără convenție");
  assert.ok(uk.missing.some((m) => /certificatul/.test(m)));

  // Regula verificată pe citatul literal (text de test) + cursul din ziua plății → impozitul.
  const db = getDb();
  db.prepare("INSERT INTO legal_sources (id, title, kind, adapter, locator) VALUES ('test-artisti', 'Lege de test', 'lege', 'manual', '{}')").run();
  db.prepare("INSERT INTO legal_source_versions (source_id, content_hash, text, is_current) VALUES ('test-artisti', 'h1', ?, 1)").run(TEST_LAW);
  db.prepare("UPDATE rules SET source_id = 'test-artisti' WHERE id = 'ro.artisti-straini.pf'").run();
  const v = verifyRule("ro.artisti-straini.pf", "test", { quote: "cota de impozit este de 7%", value: { procent: 7 } });
  assert.ok(v.ok);
  ws = withholdings(e, "2027-03-11");
  const de2 = ws.find((w) => w.eng.name === "Artist DE")!;
  assert.equal(de2.ok, true);
  assert.equal(de2.base, 5000);
  assert.equal(de2.tax, 350);
  assert.equal(de2.currency, "RON");
});
