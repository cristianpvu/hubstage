import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

process.env.HUBSTAGE_DB = path.join(mkdtempSync(path.join(tmpdir(), "hubstage-av-")), "test.db");
const { agree, numbersBackedByQuote } = await import("../src/server/legal/autoverify.ts");
const { ccrOutcomeFromText } = await import("../src/server/legal/freshness.ts");
const { computeTax } = await import("../src/server/calc/taxe.ts");

// Pașii deterministici ai verificării automate (cei cu AI sunt acoperiți de testele punții).
const quote = "reprezentând un procent de 1%, care se va adăuga la prețul de vânzare";

test("cifrele din valoare trebuie să fie scrise în citat", () => {
  assert.equal(numbersBackedByQuote({ procent: 1, se_adauga_la_pret: true }, quote), null);
  assert.match(numbersBackedByQuote({ procent: 2 }, quote)!, /procent = 2/);
});

test("doi cititori: trebuie să fie de acord pe cifră, pe „se adaugă la preț” și pe domeniu", () => {
  assert.equal(agree({ procent: 1, se_adauga_la_pret: true }, { procent: 1, se_adauga_la_pret: true }, ["sport"], ["sport"]), null);
  assert.match(agree({ procent: 1 }, { procent: 2 }, ["toate"], ["toate"])!, /procent/);
  assert.match(agree({ procent: 1, se_adauga_la_pret: true }, { procent: 1 }, ["toate"], ["toate"])!, /adaugă/);
  assert.match(agree({ procent: 1 }, { procent: 1 }, ["sport"], ["toate"])!, /domeniu/);
  assert.equal(agree({ procent: 5 }, { procent: 5 }, [], ["toate"]), null, "fără restrângere = toate");
});

test("decizia CCR: dispozitivul decide dacă legea rămâne neschimbată", () => {
  assert.equal(ccrOutcomeFromText("... CURTEA ... DECIDE: Respinge, ca neîntemeiată, excepția de neconstituționalitate ..."), "respinge");
  assert.equal(ccrOutcomeFromText("DECIDE:\nAdmite excepția de neconstituționalitate și constată că ..."), "admite");
  assert.equal(ccrOutcomeFromText("fără dispozitiv"), "necunoscut");
});

test("taxa: „se adaugă la preț”, bază fără TVA, sumă fixă, domeniu de aplicare", () => {
  const x = { gross: 10100, tickets: 50, vatBase: 8347.11 };
  const all = { appliesTo: [] as string[] };
  assert.deepEqual(computeTax({ procent: 1, se_adauga_la_pret: true }, all, x), { ok: true, amount: 100, pct: 1, applies: true, formula: "10.100 × 1/101 (adăugat peste preț, deci inclus în încasări)" });
  const fara = computeTax({ procent: 7, baza: "incasari_fara_tva" }, all, x);
  assert.ok(fara.ok && fara.amount === 584.3);
  const fix = computeTax({ lei_per_bilet: 1 }, all, x);
  assert.ok(fix.ok && fix.amount === 50);
  const sport = computeTax({ procent: 1, se_adauga_la_pret: true }, { appliesTo: ["sport"] }, { ...x, eventKind: "concert" });
  assert.ok(sport.ok && sport.amount === 0 && !sport.applies);
  const max = computeTax({ procent_max: 2 }, all, x);
  assert.ok(max.ok && max.bound && max.amount === 166.94 && /cel mult/.test(max.formula));
});

test("articolele atinse de un act modificator: din titlu, apoi din text", async () => {
  const { articlesInTitle, articlesFromText, ruleArticle } = await import("../src/server/legal/freshness.ts");
  assert.deepEqual(articlesInTitle("LEGE nr. 213 din 12 noiembrie 2026 pentru modificarea art. 8 alin. (5) din Legea nr. 227/2015 privind Codul fiscal"), [8]);
  assert.equal(articlesInTitle("ORDONANȚĂ DE URGENȚĂ nr. 90 din 2025 privind unele măsuri fiscal-bugetare"), null);
  const text = "Articolul IX. Legea nr. 139/1995 a Societății Naționale de Cruce Roșie se modifică după cum urmează: 1. La articolul 20, alineatul (1) va avea următorul cuprins: ...";
  assert.deepEqual(articlesFromText(text, 139, 1995), [20]);
  assert.equal(ruleArticle("art. 20 alin. (1)"), 20);
});

test("descoperire: clasificarea AI e validată în cod înainte să intre ceva în sistem", async () => {
  const { validateClassification } = await import("../src/server/legal/discover.ts");
  const base = { relevant: true, categorie: "timbru" as const, motiv: "m", modifica_sursa: "legea-35-1994", autoritate: "", reguli: [] as never[] };
  const reg = (id: string) => ({ id, label: "x", kind: "cota" as const, domain: "declaratii" as const, note: "" });
  const v = validateClassification({ ...base, reguli: [reg("timbru.cultural.cota"), reg("Timbru Nou"), reg("timbru.muzical.cota")] as never }, new Set(["timbru.muzical.cota"]), new Set(["legea-35-1994"]));
  assert.deepEqual(v.ok.reguli.map((r) => r.id), ["timbru.cultural.cota"]);
  assert.equal(v.dropped.length, 2);
  const other = validateClassification({ ...base, categorie: "altul" as const, reguli: [reg("a.b")] as never }, new Set(), new Set());
  assert.equal(other.ok.relevant, false);
  assert.deepEqual(other.ok.reguli, []);
  const unknownSource = validateClassification({ ...base, modifica_sursa: "lege-inventata" }, new Set(), new Set(["legea-35-1994"]));
  assert.equal(unknownSource.ok.modifica_sursa, "");
});

test("sincronizare: textul trunchiat nu înlocuiește legea; diferența pe articole", async () => {
  const { plausible, articleDiff } = await import("../src/server/legal/sync.ts");
  const law = (n: number, change = "") => Array.from({ length: n }, (_, i) => `Articolul ${i + 1}\nText ${i + 1}${i === 2 ? change : ""} ${"x".repeat(400)}`).join("\n");
  assert.equal(plausible(law(20), law(20, " modificat")), null);
  assert.match(plausible(law(20), law(5))!, /5 articole față de 20/);
  const d = articleDiff(law(10), law(11, " modificat"));
  assert.deepEqual(d.changed, ["art. 3"]);
  assert.deepEqual(d.added, ["art. 11"]);
});

test("blocajul ciclului: un singur deținător; expiră dacă procesul moare", async () => {
  const { acquireLock } = await import("../src/server/kv.ts");
  const rel = acquireLock("test-lock", "a", 60_000);
  assert.ok(rel);
  assert.equal(acquireLock("test-lock", "b", 60_000), null);
  rel!();
  assert.ok(acquireLock("test-lock", "b", 1));
  await new Promise((r) => setTimeout(r, 5));
  assert.ok(acquireLock("test-lock", "c", 60_000), "blocajul expirat poate fi preluat");
});

test("taxe din date: o regulă nouă de declarație apare în listă fără cod", async () => {
  const { getDb } = await import("../src/server/db.ts");
  const { declarationRules, deadlineRuleFor } = await import("../src/server/legal/rules.ts");
  getDb().prepare(`INSERT OR REPLACE INTO rules (id, domain, label, kind, presentation) VALUES ('timbru.nou.cota','declaratii','Timbrul nou','cota','{"declaratie":"timbru-nou","autoritate":"X","ordine":5}')`).run();
  getDb().prepare(`INSERT OR REPLACE INTO rules (id, domain, label, kind, presentation) VALUES ('timbru.nou.termen','declaratii','Termen timbru nou','termen','{"declaratie":"timbru-nou"}')`).run();
  const d = declarationRules();
  assert.equal(d[0].declId, "timbru-nou");
  assert.equal(d[0].label, "Timbru nou");
  assert.equal(deadlineRuleFor("timbru-nou"), "timbru.nou.termen");
});

test("cote pe trepte: pe tranșe vs pe total; numerele românești în citat", async () => {
  const { tieredAmount, computeTax } = await import("../src/server/calc/taxe.ts");
  const { numbersIn, numbersBackedByQuote, agree } = await import("../src/server/legal/autoverify.ts");
  const tiers = [{ pana_la: 500000, procent: 7 }, { pana_la: 2000000, procent: 6.5 }, { pana_la: null, procent: 6 }];
  assert.equal(tieredAmount(600000, tiers, "pe_transe").amount, 41500); // 500.000×7% + 100.000×6,5%
  assert.equal(tieredAmount(600000, tiers, "pe_total").amount, 39000);  // 600.000×6,5%
  assert.ok(numbersIn("suma până la 500.000 lei | 7% | b) 6,5%").has(500000));
  assert.ok(numbersIn("6,5%").has(6.5));
  const q = "a) | suma până la 500.000 lei | 7% | b) | suma între 500.001-2.000.000 lei | 6,5% | peste 2.000.000 | 6%";
  assert.equal(numbersBackedByQuote({ trepte: tiers, mod_trepte: "pe_transe" }, q), null);
  assert.match(numbersBackedByQuote({ trepte: [{ pana_la: 400000, procent: 7 }] }, q)!, /400000/);
  assert.match(agree({ trepte: tiers, mod_trepte: "pe_transe" }, { trepte: tiers, mod_trepte: "pe_total" }, [], [])!, /modul/);
  const r = computeTax({ trepte: tiers, mod_trepte: "pe_transe" }, { appliesTo: [] }, { gross: 0, tickets: 0, vatBase: 600000 });
  assert.ok(r.ok && r.amount === 41500);
});

test("contactele instituțiilor: acceptate doar de pe domeniul oficial, cu pasaj literal despre depunere", async () => {
  const { acceptContact } = await import("../src/server/contacts.ts");
  const page = "Documentațiile se depun exclusiv în format electronic, semnate cu semnătură electronică calificată, la adresa de e-mail: avizare.isubh@rdsor.ro. Petiții: petitii@igsu.ro";
  const pages = new Map([["https://isubh.igsu.ro/avizare-autorizare", page]]);
  const ok = { gasit: true, email: "avizare.isubh@rdsor.ro", citat: "se depun exclusiv în format electronic, semnate cu semnătură electronică calificată, la adresa de e-mail: avizare.isubh@rdsor.ro", pagina: "https://isubh.igsu.ro/avizare-autorizare" };
  assert.equal(acceptContact(ok, pages, "igsu.ro"), null);
  assert.match(acceptContact({ ...ok, email: "alt@rdsor.ro" }, pages, "igsu.ro")!, /nu apare pe pagină/);
  assert.match(acceptContact({ ...ok, pagina: "https://evil.example.com/x" }, pages, "igsu.ro")!, /domeniul oficial/);
  assert.match(acceptContact({ ...ok, citat: "Documentele se trimit urgent la avizare.isubh@rdsor.ro" }, pages, "igsu.ro")!, /literal/);
});

test("depuneri: termenul din regulă (zi din luna următoare / zile după eveniment)", async () => {
  const { dueFrom } = await import("../src/server/filings/plan.ts");
  assert.equal(dueFrom({ zi: 10, luna: "urmatoare" }, "2026-12-16T19:30:00"), "2027-01-10");
  assert.equal(dueFrom({ zi: 25, luna: "urmatoare" }, "2026-06-26T18:00:00"), "2026-07-25");
  assert.equal(dueFrom({ zile_dupa: 25 }, "2026-12-16T00:00:00"), "2027-01-10");
  assert.equal(dueFrom({ zi: 25 }, "2026-12-16T00:00:00"), null);
});

test("firma: CUI validat local (cifra de control) înainte de orice cerere la ANAF", async () => {
  const { normalizeCui, validCui } = await import("../src/server/company.ts");
  assert.equal(normalizeCui("RO 14399840"), "14399840");
  assert.equal(normalizeCui("14399841"), null);
  assert.ok(validCui("14399840"));
});

test("contact: o simplă adresă de contact nu e acceptată ca instrucțiune de depunere", async () => {
  const { acceptContact } = await import("../src/server/contacts.ts");
  const page = "Persoane juridice Str. Mureș nr.18-24 021 311 91 08 registratura@primarias1.ro";
  const pages = new Map([["https://www.impozitelocale1.ro/contact/", page]]);
  const r = acceptContact({ gasit: true, email: "registratura@primarias1.ro", citat: page, pagina: "https://www.impozitelocale1.ro/contact/" }, pages, "impozitelocale1.ro");
  assert.match(r!, /depunere/);
});

test("termen cu excepție pentru decembrie (timbrele: 20 ale lunii, decembrie → 31 ianuarie)", async () => {
  const { dueFrom } = await import("../src/server/filings/plan.ts");
  const v = { zi: 20, luna: "urmatoare", exceptie_decembrie: { zi: 31, luna: "ianuarie" } };
  assert.equal(dueFrom(v, "2026-11-10T19:00:00"), "2026-12-20");
  assert.equal(dueFrom(v, "2026-12-16T19:30:00"), "2027-01-31");
});

test("termen în zile lucrătoare (CREDIDAM / UPFR: 5 zile lucrătoare de la eveniment)", async () => {
  const { dueFrom } = await import("../src/server/filings/plan.ts");
  assert.equal(dueFrom({ zile_lucratoare_dupa: 5 }, "2026-12-16T19:30:00"), "2026-12-23"); // miercuri → miercurea viitoare
  assert.equal(dueFrom({ zile_lucratoare_dupa: 1 }, "2026-12-18T19:30:00"), "2026-12-21"); // vineri → luni
});

test("regulile din coadă se reîncearcă tot mai rar: 1h, 2h, 4h, 8h, apoi zilnic", async () => {
  const { retryAfterMs } = await import("../src/server/legal/autoverify.ts");
  assert.deepEqual([1, 2, 3, 4, 5, 6, 20].map((n) => retryAfterMs(n) / 3600_000), [1, 2, 4, 8, 16, 24, 24]);
});

test("termen trimestrial fără zi fixă (Crucea Roșie): ultima zi a trimestrului evenimentului", async () => {
  const { dueFrom } = await import("../src/server/filings/plan.ts");
  assert.equal(dueFrom({ periodicitate: "trimestrial" }, "2026-12-16T19:30:00"), "2026-12-31");
  assert.equal(dueFrom({ periodicitate: "trimestrial" }, "2026-02-03"), "2026-03-31");
});

test("termen: ultima zi din februarie a anului următor", async () => {
  const { dueFrom } = await import("../src/server/filings/plan.ts");
  assert.equal(dueFrom({ zi: "ultima", luna: "februarie", an: "urmator" }, "2027-06-26"), "2028-02-29");
  assert.equal(dueFrom({ zi: "ultima", luna: "februarie", an: "urmator" }, "2026-12-16"), "2027-02-28");
});
