import { test } from "node:test";
import assert from "node:assert/strict";
import { computeTax } from "../src/server/calc/taxe.ts";

const from = { appliesTo: ["concert", "festival"] };
// Forma PL-x 607: sumă fixă pe bilet, alta pe abonament, plafonată la un procent din prețul fiecărui bilet.
test("timbru fix pe bilet/abonament, plafonat la 5% din preț", () => {
  const r = computeTax({ lei_per_bilet: 2, lei_per_abonament: 5, plafon_procent: 5 }, from, {
    gross: 0, tickets: 0, vatBase: null, eventKind: "concert",
    categories: [
      { name: "General", tickets: 100, gross: 100 * 85, pass: false },   // 2 lei < 4,25
      { name: "Abonament", tickets: 10, gross: 10 * 290, pass: true },   // 5 lei < 14,5
      { name: "Student", tickets: 50, gross: 50 * 30, pass: false },     // plafon: 5% din 30 = 1,5 lei
    ],
  });
  assert.ok(r.ok);
  assert.equal(r.ok && r.amount, 200 + 50 + 75);
});

test("scenariul nu se aplică altor tipuri de evenimente", () => {
  const r = computeTax({ lei_per_bilet: 2 }, from, { gross: 1000, tickets: 10, vatBase: null, eventKind: "teatru" });
  assert.ok(r.ok && r.amount === 0 && !r.applies);
});
