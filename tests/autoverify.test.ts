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
  assert.ok(!max.ok);
});
