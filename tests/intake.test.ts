import { test } from "node:test";
import assert from "node:assert/strict";
import { extractDeterministic, findDate, findPrices, findCapacity, findPlatforms } from "../src/server/intake.ts";

const CAT = [{ id: "iabilet", name: "iaBilet" }, { id: "eventim", name: "Eventim" }, { id: "entertix", name: "Entertix" }];
const NOW = new Date("2026-12-13T10:00:00Z");

test("date RO/EN și oră", () => {
  assert.equal(findDate("Concert pe 26.06.2027 de la ora 19:30", NOW).date?.value, "2027-06-26");
  assert.equal(findDate("Concert pe 26.06.2027 de la ora 19:30", NOW).time?.value, "19:30");
  assert.equal(findDate("Sâmbătă, 14 februarie 2027", NOW).date?.value, "2027-02-14");
  assert.equal(findDate("Doors open June 5, 2027 at 8pm", NOW).date?.value, "2027-06-05");
  assert.equal(findDate("Doors open June 5, 2027 at 8pm", NOW).time?.value, "20:00");
  assert.equal(findDate("2027-03-01", NOW).date?.value, "2027-03-01");
  // fără an și deja trecută anul ăsta: anul viitor
  assert.equal(findDate("pe 10 martie", NOW).date?.value, "2027-03-10");
});

test("prețuri cu monedă și intrare liberă", () => {
  const p = findPrices("Early bird: 120 lei\nGeneral: 150 RON\nVIP - €45");
  assert.deepEqual(p.categories.map((c) => [c.name, c.price, c.currency]), [["Early bird", 120, "RON"], ["General", 150, "RON"], ["VIP", 45, "EUR"]]);
  assert.equal(findPrices("Bilet 1.200 HUF").categories[0].price, 1200);
  assert.equal(findPrices("Intrare liberă pentru toată lumea").free?.value, true);
});

test("capacitate și platforme", () => {
  assert.equal(findCapacity("capacitate 4.000 de locuri")?.value, 4000);
  assert.equal(findCapacity("Sala are 850 locuri")?.value, 850);
  assert.deepEqual(findPlatforms("Biletele se vând pe iaBilet.ro și Eventim", CAT).map((p) => p.value), ["iabilet", "eventim"]);
});

test("email întreg: nume, loc, tip, organizator, CUI", () => {
  const r = extractDeterministic(
    "Subject: Jazz sub stele 2027\nSalut, organizăm un festival open-air la Cluj-Napoca, locația Parcul Etnografic, pe 3 iulie 2027 de la 18:00.\n" +
      "Capacitate 5000 persoane. Abonament: 290 lei, O zi: 150 lei. Vindem pe iaBilet.\nArtiști: Ana Pop, Trio Nord și Mihai Lungu\nOrganizator: Sunet Viu SRL, CUI 12345678",
    CAT, NOW,
  );
  assert.equal(r.name?.value, "Jazz sub stele 2027");
  assert.equal(r.date?.value, "2027-07-03");
  assert.equal(r.city?.value, "Cluj-Napoca");
  assert.equal(r.country?.value, "RO");
  assert.equal(r.kind?.value, "festival");
  assert.equal(r.capacity?.value, 5000);
  assert.equal(r.outdoor?.value, true);
  assert.equal(r.cui?.value, "12345678");
  assert.match(r.organizer?.value ?? "", /Sunet Viu SRL/);
  assert.equal(r.categories.length, 2);
  assert.deepEqual(r.platforms.map((p) => p.value), ["iabilet"]);
  assert.deepEqual(r.artists.map((a) => a.value), ["Ana Pop", "Trio Nord", "Mihai Lungu"]);
  assert.ok(r.date!.from.includes("3 iulie 2027"));
});
