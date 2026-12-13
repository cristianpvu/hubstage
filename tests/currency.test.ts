import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

// Monede: cursuri BNR, conversii, declarații (cu regula cursului), decont și citirea monedei din rapoarte.
// Bază temporară, fără rețea: cursurile sunt scrise de test.
const dir = mkdtempSync(path.join(tmpdir(), "hubstage-fx-"));
process.env.HUBSTAGE_DB = path.join(dir, "test.db");

const { getDb } = await import("../src/server/db.ts");
const { seed } = await import("../src/server/seed.ts");
const { parseBnrXml, storeRates, rateOn, convert } = await import("../src/server/fx.ts");
const { parseCurrency } = await import("../src/money.ts");
const { computeDeclarations } = await import("../src/server/calc/declaratii.ts");
const { eventTotals, platformSales } = await import("../src/server/calc/sales.ts");
const { decont } = await import("../src/server/calc/decont.ts");
const { getEvent } = await import("../src/server/events.ts");
const { syncSource } = await import("../src/server/legal/sync.ts");
const { verifyRule } = await import("../src/server/legal/rules.ts");
const { check } = await import("../src/server/ingest/extract.ts");

const manual = path.resolve("data/legal/manual/test-curs.txt");
const day = (t: number) => new Date(t).toISOString().slice(0, 10);

before(() => {
  seed({ demo: true });
  // Un curs fictiv, constant, pe fiecare zi a vânzării festivalului demo (vânzările Eventim sunt în EUR).
  const rows = [];
  for (let t = Date.parse("2026-11-01"); t <= Date.parse("2026-12-31"); t += 86400000) {
    const d = day(t);
    const wd = new Date(t).getUTCDay();
    if (wd === 0 || wd === 6) continue; // BNR nu publică în weekend
    rows.push({ day: d, currency: "EUR", ron: 5 }, { day: d, currency: "USD", ron: 4 });
  }
  storeRates(rows);
});

after(() => rmSync(manual, { force: true }));

test("fișierul BNR: multiplicatorul se aplică (HUF e dat la 100 de unități)", () => {
  const xml = `<DataSet><Body><Cube date="2026-12-11"><Rate currency="EUR">5.3496</Rate><Rate currency="HUF" multiplier="100">1.4538</Rate></Cube>
    <Cube date="2026-12-10"><Rate currency="EUR">5.3501</Rate></Cube></Body></DataSet>`;
  const r = parseBnrXml(xml);
  assert.equal(r.length, 3);
  assert.deepEqual(r[0], { day: "2026-12-11", currency: "EUR", ron: 5.3496 });
  assert.equal(r[1].currency, "HUF");
  assert.ok(Math.abs(r[1].ron - 0.014538) < 1e-9);
});

test("cursul zilei: în weekend se folosește ultimul curs publicat; unul prea vechi e gol", () => {
  const sat = rateOn("EUR", "2026-12-12"); // sâmbătă
  assert.ok(sat.ok && sat.day === "2026-12-11" && sat.ron === 5);
  assert.equal(rateOn("RON", "2026-12-12").ok, true);
  const old = rateOn("EUR", "2027-03-01");
  assert.equal(old.ok, false);
  assert.match((old as { gap: string }).gap, /cursul BNR pentru EUR/);
});

test("conversia trece prin leu și rotunjește la bani", () => {
  const c = convert(100, "EUR", "USD", "2026-12-11");
  assert.ok(c.ok && c.amount === 125 && c.rates.length === 2);
  const same = convert(42.5, "EUR", "EUR", "2026-12-11");
  assert.ok(same.ok && same.amount === 42.5 && same.rates.length === 0);
});

test("moneda scrisă în raport: lei → RON, € → EUR, coduri ISO; restul nu se ghicește", () => {
  assert.equal(parseCurrency("lei"), "RON");
  assert.equal(parseCurrency("€"), "EUR");
  assert.equal(parseCurrency("usd"), "USD");
  assert.equal(parseCurrency("kr"), null);
  assert.equal(parseCurrency(""), null);
});

test("Tablou: vânzările în EUR intră în totalul evenimentului (în lei) la cursul din ziua lor, cu sumele originale păstrate", () => {
  const e = getEvent("jazz-in-the-park")!;
  const t = eventTotals(e);
  assert.equal(t.currency, "RON");
  assert.equal(t.by.EUR, 30720);
  assert.equal(t.by.RON, 306680 + 84300);
  assert.equal(t.gaps.length, 0);
  assert.equal(t.converted, true);
  assert.equal(t.gross, 306680 + 84300 + 30720 * 5);
  const ev = platformSales(e).find((p) => p.platformId === "eventim")!;
  assert.equal(ev.gross, 30720 * 5);
  assert.deepEqual(Object.keys(ev.by), ["EUR"]);
});

test("Declarații: fără regula cursului verificată, vânzările în valută lasă golul (nu o conversie presupusă)", () => {
  const rep = computeDeclarations("jazz-in-the-park");
  assert.ok(rep.fxGap && /EUR/.test(rep.fxGap));
  assert.equal(rep.totals.by.EUR, 30720);
  assert.equal(rep.totals.gross, 306680 + 84300, "totalul în lei nu include ce nu se poate converti");
  const tva = rep.lines.find((l) => l.id === "tva")!;
  assert.equal(tva.ok, false);
  // Un eveniment doar în lei nu e atins
  assert.equal(computeDeclarations("best-of-vienna").fxGap, null);
});

test("Declarații: cu regula cursului verificată, încasările în valută se trec în lei la cursul din ziua dată de regulă", async () => {
  mkdirSync(path.dirname(manual), { recursive: true });
  writeFileSync(manual, `Lege de test privind cursul\nArticolul 1\nPentru încasările în valută se utilizează cursul de schimb comunicat de Banca Națională a României în ziua încasării.\n${"Text de umplutură pentru lungime. ".repeat(10)}`);
  const db = getDb();
  db.prepare(`INSERT OR REPLACE INTO legal_sources (id, title, kind, adapter, locator) VALUES ('test-curs', 'Lege de test', 'lege', 'manual', '{}')`).run();
  db.prepare(`UPDATE rules SET source_id = 'test-curs' WHERE id = 'curs.valutar.vanzari'`).run();
  assert.equal((await syncSource("test-curs")).outcome, "nou");
  const v = verifyRule("curs.valutar.vanzari", "test", {
    quote: "se utilizează cursul de schimb comunicat de Banca Națională a României în ziua încasării", value: { zi: "ziua_vanzarii" },
  });
  assert.equal(v.ok, true);
  const rep = computeDeclarations("jazz-in-the-park");
  assert.equal(rep.fxGap, null);
  assert.equal(rep.totals.gross, 306680 + 84300 + 30720 * 5);
  assert.ok(rep.fx && rep.fx.currencies.join() === "EUR" && rep.fx.rates.every((r) => r.ron === 5));
});

test("Decont: viramentele în EUR se compară în EUR; unul în lei pentru vânzări în EUR se convertește la cursul din ziua lui", () => {
  const e = getEvent("jazz-in-the-park")!;
  const d1 = decont(e);
  const ev = d1.platforms.find((p) => p.platformId === "eventim")!;
  assert.equal(ev.currency, "EUR");
  assert.equal(ev.status, "corect");
  assert.ok(d1.payouts.filter((p) => p.platformId === "eventim").every((p) => p.currency === "EUR" && p.rates.length === 0));

  // Un virament în lei pentru un raport în EUR: așteptat = brut EUR × curs − comision din contract.
  const db = getDb();
  const p = d1.payouts.find((x) => x.platformId === "eventim" && x.received != null)!;
  const expectedRon = Math.round((p.gross * 5 - (p.gross * 5 * 6.5) / 100) * 100) / 100;
  db.prepare("UPDATE payouts SET currency = 'RON', amount = ? WHERE id = ?").run(expectedRon - 100, p.id);
  const d2 = decont(e);
  const q = d2.payouts.find((x) => x.id === p.id)!;
  assert.equal(q.currency, "RON");
  assert.equal(q.gross, Math.round(p.gross * 5 * 100) / 100);
  assert.equal(q.rates.length, 1);
  assert.equal(q.diff, -100);
  db.prepare("UPDATE payouts SET currency = 'EUR', amount = ? WHERE id = ?").run(p.received, p.id);
});

test("Raport: moneda citită se păstrează pe rânduri; o monedă necunoscută blochează confirmarea", () => {
  const meta = { categories: [{ name: "O zi", price: 150, capacity: 6000 }], contracts: { eventim: { procent: 6.5, moneda: "EUR" } } };
  const base = { platforma: "Eventim", eveniment: "Jazz in the Park", perioada: "01.12.2026", cumulativ: false, text_sursa: [], observatii: "", total_bilete: 2, total_brut: 58, total_comision: null };
  const line = { categorie_raport: "O zi", categorie_eveniment: "O zi", pret_unitar: 29, bilete: 2, valoare_bruta: 58, comision: null, data: "", moneda: "" };
  const eur = check({ ...base, moneda: "€", linii: [line] }, { name: "Jazz in the Park" }, meta, "eventim", "Eventim");
  assert.equal(eur.lines[0].currency, "EUR");
  assert.deepEqual(eur.lines[0].uncertain, [], "prețul în EUR nu se compară cu prețul categoriei în lei");
  assert.equal(eur.blocking.length, 0);
  // Raport fără monedă scrisă: moneda contractului cu platforma
  assert.equal(check({ ...base, moneda: "", linii: [line] }, { name: "Jazz in the Park" }, meta, "eventim", "Eventim").lines[0].currency, "EUR");
  const bad = check({ ...base, moneda: "kr", linii: [line] }, { name: "Jazz in the Park" }, meta, "eventim", "Eventim");
  assert.ok(bad.blocking.includes("Monedă"));
});
