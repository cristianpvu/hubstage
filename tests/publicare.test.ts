import { test } from "node:test";
import assert from "node:assert/strict";
import { allocation, missingFor, prepublishChecks, type CheckInput } from "../src/server/publicare.ts";

const base: CheckInput = {
  date: "2027-03-01", today: "2026-12-13", venue: "Sala Mare", capacity: 1000, free: false,
  categories: [{ name: "General", price: 100, capacity: 800 }, { name: "VIP", price: 300, capacity: 200 }],
  channels: [
    { id: "a", name: "A", procent: 5, plata_zile: 10, email: "a@x.example", cota: 600 },
    { id: "b", name: "B", procent: 6, plata_zile: 14, email: "b@x.example", cota: 400 },
  ],
  description: "O descriere suficient de lungă ca să treacă de pragul minim de șaizeci de caractere.", poster: true,
};
const failing = (x: CheckInput) => prepublishChecks(x).filter((c) => !c.ok).map((c) => c.id);

test("verificări: totul în regulă", () => {
  assert.deepEqual(failing(base), []);
});

test("verificări: cote peste capacitate, categorii fără preț și peste capacitate, comision lipsă", () => {
  const x: CheckInput = {
    ...base,
    categories: [{ name: "General", price: 0, capacity: 900 }, { name: "VIP", price: 300, capacity: 200 }],
    channels: [{ ...base.channels[0], cota: 700 }, { ...base.channels[1], procent: null }],
  };
  const f = failing(x);
  assert.ok(f.includes("cote"));
  assert.ok(f.includes("preturi"));
  assert.ok(f.includes("categorii-capacitate"));
  assert.ok(f.includes("comision"));
});

test("verificări: intrare liberă nu cere prețuri", () => {
  assert.ok(!failing({ ...base, free: true, categories: [] }).includes("preturi"));
});

test("ce lipsește unui canal", () => {
  assert.deepEqual(missingFor({ ...base.channels[0], procent: null, email: null }, { ...base, poster: false }), ["afiș", "comision", "adresă de contact"]);
});

test("cote: mută biletele care rămân nevândute de la canalul lent la cel care rămâne fără", () => {
  // A: cotă 600, vândut 500, 10/zi → în 30 de zile ar vinde 300, dar mai are doar 100 → îi lipsesc 200.
  // B: cotă 400, vândut 100, 2/zi → ar vinde 60, mai are 300 → îi rămân 240 nevândute.
  const r = allocation([
    { id: "a", name: "A", cota: 600, sold: 500, rate14: 10 },
    { id: "b", name: "B", cota: 400, sold: 100, rate14: 2 },
  ], 30);
  assert.equal(r.rows[0].soldOutIn, 10);
  assert.deepEqual(r.moves.map((m) => [m.from, m.to, m.tickets]), [["b", "a", 200]]);
});

test("cote: fără cote, fără sugestii", () => {
  assert.equal(allocation([{ id: "a", name: "A", cota: null, sold: 10, rate14: 1 }], 20).moves.length, 0);
});
