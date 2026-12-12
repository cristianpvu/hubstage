import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

process.env.HUBSTAGE_DB = path.join(mkdtempSync(path.join(tmpdir(), "hubstage-ex-")), "test.db");
const { check, nameMatches } = await import("../src/server/ingest/extract.ts");

// Verificările deterministe de după citirea AI: nu depind de model, deci se testează direct.
const meta = {
  categories: [
    { name: "Cat. 1", price: 390, capacity: 600 }, { name: "Cat. 2", price: 290, capacity: 1100 },
    { name: "Cat. 3", price: 200, capacity: 1600 }, { name: "Balcon", price: 150, capacity: 700 },
  ],
  contracts: { entertix: { procent: 6 }, roticket: { procent: 6 }, iabilet: { procent: 5.5 } },
};
const ev = { name: "Best of Vienna" };
const base = { platforma: "", eveniment: "Best of Vienna · Sala Palatului", perioada: "13.12.2026 – 14.12.2026", cumulativ: false, moneda: "lei", text_sursa: [], observatii: "" };
const line = (cr: string, ce: string, p: number, n: number, g = p * n, c: number | null = null) =>
  ({ categorie_raport: cr, categorie_eveniment: ce, pret_unitar: p, bilete: n, valoare_bruta: g, comision: c, data: "", moneda: "" });

test("raport curat: totul sigur, comision ca în contract", () => {
  const r = check({ ...base, platforma: "iaBilet", linii: [line("Cat. 1", "Cat. 1", 390, 18), line("Balcon", "Balcon", 150, 22)], total_bilete: 40, total_brut: 10320, total_comision: 567.6 }, ev, meta, "iabilet", "iaBilet");
  assert.deepEqual(r.fields.filter((f) => !f.sure).map((f) => f.label), []);
  assert.equal(r.sumT, 40);
  assert.ok(r.lines.every((l) => l.uncertain.length === 0));
  assert.equal(r.lines[0].sold_on, "2026-12-14");
});

test("Entertix: comisionul greșit e semnalat, dar nu blochează confirmarea automată (merge în Decont)", () => {
  const g = 2730, c = 196.56;
  const r = check({ ...base, platforma: "Entertix", linii: [line("CAT I", "Cat. 1", 390, 7, g, c)], total_bilete: null, total_brut: null, total_comision: null }, ev, meta, "entertix", "Entertix");
  const com = r.fields.find((f) => f.label === "Comision")!;
  assert.match(com.value, /contractul spune 6%/);
  assert.deepEqual(r.blocking, []);
});

test("raport curat: se confirmă automat; categoria ambiguă îl ține pentru organizator", () => {
  const ok = check({ ...base, platforma: "iaBilet", linii: [line("Cat. 1", "Cat. 1", 390, 1)], total_bilete: 1, total_brut: 390, total_comision: null }, ev, meta, "iabilet", "iaBilet");
  assert.deepEqual(ok.blocking, []);
  const amb = check({ ...base, platforma: "roticket", linii: [line("LOJA/BALC", "Balcon", 150, 4)], total_bilete: 4, total_brut: 600, total_comision: 36 }, ev, meta, "roticket", "Roticket");
  assert.equal(amb.blocking.length, 1);
  assert.match(amb.blocking[0], /LOJA\/BALC/);
});

test("Roticket: categoria „LOJA/BALC” ajunge la om, cu opțiunea la același preț", () => {
  const r = check({ ...base, platforma: "roticket", linii: [line("CAT 2", "Cat. 2", 290, 5), line("LOJA/BALC", "", 150, 4)], total_bilete: 9, total_brut: 2050, total_comision: 123 }, ev, meta, "roticket", "Roticket");
  const cat = r.fields.find((f) => f.label.startsWith("Categoria"))!;
  assert.equal(cat.sure, false);
  assert.deepEqual(cat.options, ["Balcon"]);
  assert.deepEqual(r.lines[1].uncertain, ["category"]);
  // comisionul dat doar ca total se împarte pe rânduri proporțional cu valoarea
  assert.equal(r.lines[0].commission! + r.lines[1].commission!, 123);
});

test("o categorie pusă la alt preț decât în eveniment nu e acceptată tacit", () => {
  const r = check({ ...base, platforma: "iaBilet", linii: [line("Cat. 1", "Cat. 1", 350, 2)], total_bilete: 2, total_brut: 700, total_comision: null }, ev, meta, "iabilet", "iaBilet");
  assert.deepEqual(r.lines[0].uncertain, ["category", "unit_price"]);
});

test("totalul din raport care nu bate cu suma rândurilor e semnalat", () => {
  const r = check({ ...base, platforma: "iaBilet", linii: [line("Cat. 3", "Cat. 3", 200, 10)], total_bilete: 11, total_brut: 2200, total_comision: null }, ev, meta, "iabilet", "iaBilet");
  assert.equal(r.fields.find((f) => f.label === "Total")!.sure, false);
});

test("valoare greșită pe rând (preț × bilete ≠ valoare) e semnalată", () => {
  const r = check({ ...base, platforma: "iaBilet", linii: [line("Cat. 3", "Cat. 3", 200, 10, 2100)], total_bilete: 10, total_brut: 2100, total_comision: null }, ev, meta, "iabilet", "iaBilet");
  assert.ok(r.lines[0].uncertain.includes("gross"));
  assert.ok(r.fields.some((f) => f.label === "Valoare Cat. 3" && !f.sure));
});

test("numele categoriei: variantele clare trec, „LOJA/BALC” nu", () => {
  assert.ok(nameMatches("CAT I", "Cat. 1"));
  assert.ok(nameMatches("Kategorie 2 / Cat. 2", "Cat. 2"));
  assert.ok(nameMatches("Balkon / Balcon", "Balcon"));
  assert.ok(nameMatches("BALCON", "Balcon"));
  assert.ok(!nameMatches("LOJA/BALC", "Balcon"));
  assert.ok(!nameMatches("CAT 2", "Cat. 3"));
  assert.ok(!nameMatches("VIP", "Cat. 1"));
});

test("AI-ul pune „LOJA/BALC” la Balcon din cauza prețului: tot ajunge la om", () => {
  const r = check({ ...base, platforma: "roticket", linii: [line("LOJA/BALC", "Balcon", 150, 4)], total_bilete: 4, total_brut: 600, total_comision: 36 }, ev, meta, "roticket", "Roticket");
  assert.deepEqual(r.lines[0].uncertain, ["category"]);
  assert.deepEqual(r.fields.find((f) => f.label.startsWith("Categoria"))!.options, ["Balcon"]);
});

test("o categorie potrivită o dată de organizator se potrivește singură data viitoare", () => {
  const read = { ...base, platforma: "roticket", linii: [line("LOJA/BALC", "", 150, 4)], total_bilete: 4, total_brut: 600, total_comision: 36 };
  assert.equal(check(read, ev, meta, "roticket", "Roticket").blocking.length, 1);
  const r = check(read, ev, { ...meta, aliases: { "loja balc": "Balcon" } }, "roticket", "Roticket");
  assert.deepEqual(r.blocking, []);
  assert.equal(r.lines[0].category, "Balcon");
});

test("starea unui raport în flux: întrebare doar pentru alegeri, problemă pentru orice altă nepotrivire", async () => {
  const { reportState } = await import("../src/server/calc/sales.ts");
  const ex = (o: object) => JSON.stringify(o);
  assert.equal(reportState({ status: "confirmat", extraction: ex({}) }), "adaugat");
  assert.equal(reportState({ status: "de_verificat", extraction: ex({ pending: true, note: "Se citește raportul…" }) }), "citire");
  assert.equal(reportState({ status: "de_verificat", extraction: ex({ pending: true, note: "AI-ul e oprit (AI_PROVIDER)." }) }), "problema");
  assert.equal(reportState({ status: "de_verificat", extraction: ex({ fields: [{ label: "Categoria „X”", value: "", sure: false, options: ["Balcon"] }] }) }), "intrebare");
  assert.equal(reportState({ status: "de_verificat", extraction: ex({ fields: [{ label: "Total", value: "", sure: false }] }) }), "problema");
});

test("cifrele citite trebuie să apară în fișier (Excel/CSV): una inventată blochează confirmarea", async () => {
  const { check, numbersInText } = await import("../src/server/ingest/extract.ts");
  assert.ok(numbersInText("Total;1.234,50;12").includes(1234.5));
  assert.ok(numbersInText("Total,\"1,234.50\",12").includes(1234.5));
  const read = {
    platforma: "iaBilet", eveniment: "Concert", perioada: "", cumulativ: false, moneda: "lei", observatii: "", text_sursa: [],
    linii: [{ categorie_raport: "Cat 1", categorie_eveniment: "Cat 1", pret_unitar: 100, bilete: 3, valoare_bruta: 300, comision: null, data: "", moneda: "" }],
    total_bilete: 3, total_brut: 300, total_comision: null,
  };
  const meta = { categories: [{ name: "Cat 1", price: 100, capacity: 100 }] };
  const ok = check(read, { name: "Concert" }, meta, "iabilet", "iaBilet", "Categorie;Pret;Bilete;Valoare\nCat 1;100;3;300\nTotal;;3;300");
  assert.deepEqual(ok.blocking, []);
  const bad = check(read, { name: "Concert" }, meta, "iabilet", "iaBilet", "Categorie;Pret;Bilete;Valoare\nCat 1;100;4;400\nTotal;;4;400");
  assert.ok(bad.blocking.includes("Cifrele din fișier"));
});

test("raportul CSV cu antet recunoscut se citește direct, fără AI, și trece verificările", async () => {
  const { readFileSync } = await import("node:fs");
  const { readTabular, check, parseNum } = await import("../src/server/ingest/extract.ts");
  assert.equal(parseNum("4.680,00"), 4680);
  assert.equal(parseNum("4,680.00"), 4680);
  assert.equal(parseNum("304.2"), 304.2);
  assert.equal(parseNum("4.680"), 4680);
  const cats = [{ name: "Cat. 1", price: 390, capacity: 100 }, { name: "Cat. 2", price: 290, capacity: 100 }, { name: "Cat. 3", price: 200, capacity: 100 }, { name: "Balcon", price: 150, capacity: 100 }];
  const text = readFileSync("data/samples/entertix-best-of-vienna-13-14dec.csv", "utf8");
  const read = readTabular(text, cats);
  assert.ok(read);
  assert.equal(read.linii.length, 4);
  assert.deepEqual(read.linii.map((l) => l.categorie_eveniment), ["Cat. 1", "Cat. 2", "Cat. 3", "Balcon"]);
  const c = check(read, { name: "Best of Vienna" }, { categories: cats }, "entertix", "Entertix", text);
  assert.deepEqual(c.blocking, []);
  assert.equal(readTabular("un text oarecare\nfără tabel", cats), null);
});
