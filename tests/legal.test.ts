import { test, before } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

// Testele rulează pe o bază temporară și pe o sursă „manual” scrisă de test, ca să nu depindă de rețea.
const dir = mkdtempSync(path.join(tmpdir(), "hubstage-"));
process.env.HUBSTAGE_DB = path.join(dir, "test.db");

const { getDb } = await import("../src/server/db.ts");
const { seed } = await import("../src/server/seed.ts");
const { syncSource } = await import("../src/server/legal/sync.ts");
const { resolveRule, verifyRule } = await import("../src/server/legal/rules.ts");
const { containsQuote, chunkByArticle, normalize } = await import("../src/server/legal/text.ts");
const { computeDeclarations } = await import("../src/server/calc/declaratii.ts");
const { retrieve } = await import("../src/server/legal/ask.ts");

const manualDir = path.resolve("data/legal/manual");
const LAW_V1 = `Lege de test privind timbrul
Articolul 1
(1) Timbrul muzical se aplică asupra prețului biletelor de intrare la spectacolele muzicale.
(2) Cota timbrului muzical este de 5% din prețul biletului.
Articolul 2
Sumele se virează până la data de 25 a lunii următoare celei în care au fost încasate.
${"Text de umplutură pentru lungime. ".repeat(10)}`;

before(() => {
  seed({ demo: true });
  mkdirSync(manualDir, { recursive: true });
  writeFileSync(path.join(manualDir, "test-timbru.txt"), LAW_V1);
  const db = getDb();
  db.prepare(`INSERT OR REPLACE INTO legal_sources (id, title, kind, adapter, locator) VALUES ('test-timbru', 'Lege de test', 'lege', 'manual', '{}')`).run();
  db.prepare(`UPDATE rules SET source_id = 'test-timbru' WHERE id = 'timbru.muzical.cota'`).run();
});

test("normalizarea: sedilă vs virgulă și spații nu strică un citat corect", () => {
  assert.ok(containsQuote("Cota  timbrului este de 5%,\n plătită lunar", "cota timbrului este de 5%"));
  assert.equal(normalize("ţară şi ştiinţă"), "țară și știință");
  assert.ok(!containsQuote("Cota este de 5%", "Cota este de 2%"));
  assert.ok(!containsQuote("orice text", "scurt"), "citatele prea scurte nu dovedesc nimic");
});

test("tăierea pe articole păstrează referința", () => {
  const refs = chunkByArticle(LAW_V1).map((c) => c.ref);
  assert.deepEqual(refs, ["preambul", "art. 1", "art. 2"]);
});

test("o regulă neverificată nu intră în calcule", () => {
  const r = resolveRule("timbru.muzical.cota");
  assert.equal(r.ok, false);
});

test("verificarea cere un citat care există literal în sursa sincronizată", async () => {
  assert.equal((await syncSource("test-timbru")).outcome, "nou");
  const bad = verifyRule("timbru.muzical.cota", "test", { quote: "Cota timbrului muzical este de 2% din prețul biletului." });
  assert.equal(bad.ok, false);
  const good = verifyRule("timbru.muzical.cota", "test", { quote: "Cota timbrului muzical este de 5% din prețul biletului.", sourceRef: "art. 1 alin. (2)", value: { procent: 5 } });
  assert.equal(good.ok, true);
  const r = resolveRule<{ procent: number }>("timbru.muzical.cota");
  assert.ok(r.ok && r.value.procent === 5 && r.from.sourceRef === "art. 1 alin. (2)");
});

test("căutarea găsește articolul, fără diacritice în întrebare", () => {
  const hits = retrieve("ce cota are timbrul muzical");
  assert.ok(hits.some((h) => h.source_id === "test-timbru" && h.ref.startsWith("art. 1")));
});

test("legea se schimbă fără să atingă citatul: regula rămâne valabilă", async () => {
  writeFileSync(path.join(manualDir, "test-timbru.txt"), LAW_V1 + "\nArticolul 3\nO dispoziție nouă, fără legătură.");
  assert.equal((await syncSource("test-timbru")).outcome, "schimbat");
  assert.equal(resolveRule("timbru.muzical.cota").ok, true);
});

test("legea schimbă cota: regula iese imediat din calcule", async () => {
  writeFileSync(path.join(manualDir, "test-timbru.txt"), LAW_V1.replace("este de 5%", "este de 2%"));
  assert.equal((await syncSource("test-timbru")).outcome, "schimbat");
  const r = resolveRule("timbru.muzical.cota");
  assert.equal(r.ok, false);
  assert.match((r as { gap: string }).gap, /s-a modificat recent/);
});

test("declarațiile fără reguli verificate apar ca goluri, nu ca sume estimate", () => {
  const rep = computeDeclarations("best-of-vienna");
  // seed-ul demo (src/server/demo.ts), doar rapoartele confirmate
  assert.equal(rep.totals.tickets, 3084);
  assert.equal(rep.totals.gross, 700600);
  assert.equal(rep.dueTotal, 0);
  assert.equal(rep.gaps, rep.lines.length);
  for (const l of rep.lines) assert.equal(l.ok, false);
});

test("actul se alege după anul din titlu, nu după filtrul API-ului", async () => {
  const { titleMatches } = await import("../src/server/legal/portal-legislativ.ts");
  assert.ok(titleMatches("LEGE nr. 227 din 8 septembrie 2015    privind Codul fiscal", 227, 2015));
  assert.ok(!titleMatches("LEGE nr. 227 din 7 iunie 2006 (*republicată*) privind prevenirea şi combaterea dopajului", 227, 2015));
  assert.ok(!titleMatches("LEGE nr. 139 din 28 octombrie 1996 pentru ratificarea Acordului", 139, 1995));
  assert.ok(titleMatches("LEGE nr. 60 din 23 septembrie 1991 privind organizarea şi desfăşurarea adunărilor publice", 60, 1991));
  assert.ok(!titleMatches("LEGE nr. 60 din 29 octombrie 1974 *** Republicat Legea sanitară veterinara", 60, 1991));
});

test("citat din mai multe bucăți: fiecare bucată trebuie să fie literală", () => {
  const text = "d) timbrul muzical, în valoare de 5% din prețul unui bilet; e) altceva. (3) Timbrele se aplică pe fiecare bilet vândut și se adaugă la preț.";
  assert.ok(containsQuote(text, "d) timbrul muzical, în valoare de 5% din prețul unui bilet; [...] (3) Timbrele se aplică pe fiecare bilet vândut"));
  assert.ok(!containsQuote(text, "d) timbrul muzical, în valoare de 6% din prețul unui bilet; [...] (3) Timbrele se aplică pe fiecare bilet vândut"));
  assert.ok(!containsQuote(text, "d) timbrul muzical, în valoare de 5% din prețul unui bilet; [...] (3)"), "bucată prea scurtă");
});

test("acte fără articole (norme, metodologii): textul se împarte fără să se piardă nimic", () => {
  const long = Array.from({ length: 400 }, (_, i) => `Rândul ${i} ${"text ".repeat(20)}`).join("\n");
  const chunks = chunkByArticle(`Norme metodologice\n${long}\nFINALUL TEXTULUI`);
  assert.ok(chunks.length > 5);
  assert.ok(chunks.some((c) => c.text.includes("FINALUL TEXTULUI")), "finalul textului trebuie să fie găsit");
  assert.ok(chunks.every((c) => c.text.length <= 4000));
});

test("chunkByArticle recunoaște articolele din actele UE (engleză) și germane", () => {
  const c = chunkByArticle("Title\nArticle 53\nThe place of supply of services in respect of admission.\nArticle 54\n1. The place of supply...\nArtikel 3\nText.");
  assert.deepEqual(c.map((x) => x.ref), ["preambul", "art. 53", "art. 54", "art. 3"]);
});
