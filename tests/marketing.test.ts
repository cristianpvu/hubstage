import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

const dir = mkdtempSync(path.join(tmpdir(), "hubstage-mk-"));
process.env.HUBSTAGE_DB = path.join(dir, "test.db");
const { getDb } = await import("../src/server/db.ts");
const mk = await import("../src/server/marketing.ts");

const db = getDb();
db.prepare("INSERT INTO platforms (id, name) VALUES ('ia', 'IA'), ('ev', 'EV')").run();
db.prepare("INSERT INTO events (id, name, starts_at, meta) VALUES ('a', 'Concert A', '2027-02-01T20:00:00', '{}'), ('b', 'Festival B', '2027-06-01T20:00:00', '{}')").run();

// Export fictiv de la două platforme, cu antete diferite (RO / EN) și un cumpărător comun.
const ia = mk.splitRows([
  "Nr comanda;Nume;Email;Oras;Categorie;Bilete;Suma;Data;Newsletter;utm_source;utm_campaign;Cod promo",
  "1001;Ana Pop;Ana.Pop@Example.com;Cluj-Napoca;VIP;2;600;01.12.2026;Da;instagram;lansare;",
  "1002;Dan Ion;dan@example.com;Iași;General;1;150;02.12.2026;Nu;;;STUDENT",
  "1003;Fara Email;;Iași;General;1;150;02.12.2026;Da;;;",
].join("\n"));
const ev = mk.splitRows([
  "Order ID,First name,Last name,E-mail,City,Ticket type,Quantity,Total,Order date,Marketing opt-in,utm_source,utm_campaign",
  "X9,Ana,Pop,ana.pop@example.com,Cluj-Napoca,General,1,150,2026-12-05,no,facebook,retargeting",
  "X10,Ion,Rus,ion@example.com,Brașov,General,1,150,2026-12-06,yes,instagram,lansare",
].join("\n"));

test("maparea automată recunoaște antete RO și EN", () => {
  const a = mk.autoMap(ia).mapping, b = mk.autoMap(ev).mapping;
  assert.equal(a.email, 2); assert.equal(a.nume_complet, 1); assert.equal(a.consimtamant, 8); assert.equal(a.promo, 11); assert.equal(a.comanda, 0);
  assert.equal(b.email, 3); assert.equal(b.prenume, 1); assert.equal(b.nume, 2); assert.equal(b.consimtamant, 9); assert.equal(b.suma, 7);
});

test("dedupe pe email între platforme; consimțământul dat o dată rămâne", () => {
  const r1 = mk.importAudience({ owner: 7, eventId: "a", platformId: "ia", rows: ia, ...mk.autoMap(ia) });
  assert.equal(r1.noi, 2); assert.equal(r1.sarite, 1); assert.equal(r1.comenzi, 2);
  const r2 = mk.importAudience({ owner: 7, eventId: "a", platformId: "ev", rows: ev, ...mk.autoMap(ev) });
  assert.equal(r2.noi, 1); assert.equal(r2.existente, 1);
  // Reimportul aceluiași fișier nu dublează comenzile.
  const r3 = mk.importAudience({ owner: 7, eventId: "a", platformId: "ev", rows: ev, ...mk.autoMap(ev) });
  assert.equal(r3.comenzi, 0);
  const ps = mk.profiles(7);
  assert.equal(ps.length, 3);
  const ana = ps.find((p) => p.email === "ana.pop@example.com")!;
  assert.deepEqual(ana.platforms.sort(), ["ev", "ia"]);
  assert.equal(ana.consent, 1, "„no” din al doilea export nu retrage consimțământul din primul");
  assert.equal(ana.spend, 750);
  assert.equal(mk.audience(7, "a").multiPlatform, 1);
});

test("segmente și trimiterea doar către cei cu consimțământ", () => {
  const ps = mk.profiles(7);
  assert.equal(mk.applyFilters(ps, { minCheltuit: 500 }, "2026-12-13").length, 1);
  assert.equal(mk.applyFilters(ps, { oras: "iasi" }, "2026-12-13").length, 1);
  assert.equal(mk.applyFilters(ps, { faraEveniment: "b" }, "2026-12-13").length, 3);
  assert.equal(mk.applyFilters(ps, { ultimeleZile: 9 }, "2026-12-13").length, 2);
  const r = mk.sendCampaign(7, { eventId: "a", subject: "Bilete", body: "Salut {prenume}, vezi {link}", filters: { eveniment: "a" }, segmentName: "toți", target: "https://bilete.example/a", now: "2026-12-13" });
  assert.equal(r.recipients, 2); assert.equal(r.excluded, 1);
  assert.equal(mk.render("Salut {prenume}!", { prenume: null }), "Salut prietene!");
});

test("atribuire: comenzi pe utm + clicuri pe link, conversie, ROAS", () => {
  const l = mk.createLink(7, { eventId: "a", label: "Story", target: "https://bilete.example/a?x=1", source: "instagram", medium: "social", campaign: "lansare", spend: 100 });
  assert.match(mk.destination(l), /x=1&utm_source=instagram&utm_medium=social&utm_campaign=lansare/);
  for (let i = 0; i < 10; i++) assert.ok(mk.hit(l.code, "https://l.instagram.com/"));
  const a = mk.attribution(7, "a");
  const ig = a.rows.find((r) => r.source === "instagram" && r.campaign === "lansare")!;
  assert.equal(ig.orders, 2); assert.equal(ig.revenue, 750); assert.equal(ig.clicks, 10);
  assert.equal(ig.conv, 0.2); assert.equal(ig.roas, 7.5); assert.equal(ig.cpt, 100 / 3);
  assert.equal(a.promo[0].code, "STUDENT");
  assert.equal(mk.hit("nuexista", null), null);
});

test("pixeli: formate validate, fragment doar pentru cei configurați", () => {
  assert.throws(() => mk.savePixels(7, { ga4: "UA-123" }));
  mk.savePixels(7, { ga4: "g-abc1234567", meta: "1234 5678 9012" });
  const p = mk.pixelsOf(7);
  assert.equal(p.ga4, "G-ABC1234567"); assert.equal(p.meta, "123456789012");
  const s = mk.snippet(p);
  assert.match(s, /gtag\('config', 'G-ABC1234567'\)/); assert.match(s, /fbq\('init', '123456789012'\)/); assert.doesNotMatch(s, /ttq/);
});
