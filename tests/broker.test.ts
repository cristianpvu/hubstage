import { test } from "node:test";
import assert from "node:assert/strict";
import { avgDelay, effectiveCost, fairTerms, recommend, redFlags, type Terms } from "../src/server/calc/broker.ts";

const base: Terms = {
  commission: 5, buyer_fee: 3, fee_payer: "cumparator", payout_mode: "dupa_eveniment", payout_days: 7, rebate_pct: 0, advance: null,
  advance_recoup: null, exclusivity_pct: 0, term_years: 1, auto_renew: false, refund_liability: "platforma", chargeback: "platforma",
  data_export: true, segregated: true,
};
const sc = { gross: 100000, tickets: 1000, avgPrice: 100, sellDays: 60, rate: 15 };

test("cost efectiv: comision + așteptarea banilor", () => {
  const c = effectiveCost(base, sc);
  assert.equal(c.commission, 5000);
  assert.equal(c.avgDelayDays, 37); // 60/2 + 7
  const expectedWait = 95000 * (1 - Math.pow(1.15, -37 / 365));
  assert.ok(Math.abs(c.waiting - expectedWait) < 0.01);
  assert.ok(Math.abs(c.total - (5000 + expectedWait)) < 0.02);
  assert.equal(c.fanPrice, 103);
});

test("plata săptămânală costă mai puțin decât plata după eveniment", () => {
  assert.equal(avgDelay({ payout_mode: "saptamanal", payout_days: 3 }, 60), 6.5);
  assert.ok(effectiveCost({ ...base, payout_mode: "saptamanal", payout_days: 3 }, sc).total < effectiveCost(base, sc).total);
});

test("rabatul, taxa suportată de organizator și avansul intră în cost", () => {
  const r = effectiveCost({ ...base, rebate_pct: 2 }, sc);
  assert.equal(r.rebate, 2000);
  const inside = effectiveCost({ ...base, fee_payer: "organizator" }, sc);
  assert.equal(inside.insideFee, 3000);
  assert.equal(inside.fanPrice, 100);
  const adv = effectiveCost({ ...base, advance: 50000, advance_recoup: "dupa_eveniment" }, sc);
  assert.ok(adv.advanceValue > 0 && adv.total < effectiveCost(base, sc).total);
});

test("clauze de risc și Fair Terms", () => {
  assert.deepEqual(redFlags(base), []);
  assert.ok(fairTerms(base));
  const bad: Terms = { ...base, exclusivity_pct: 100, term_years: 5, auto_renew: true, data_export: false, refund_liability: "organizator", segregated: false, payout_days: 45 };
  const ids = redFlags(bad).map((f) => f.id).sort();
  assert.deepEqual(ids, ["cont-separat", "date", "durata", "exclusivitate", "plata-tarzie", "reinnoire", "retururi"]);
  assert.ok(!fairTerms(bad));
  // nespecificat ≠ risc, dar nici Fair Terms
  const unknown: Terms = { ...base, segregated: null, data_export: null };
  assert.deepEqual(redFlags(unknown), []);
  assert.ok(!fairTerms(unknown));
});

test("recomandarea evită riscurile grave chiar dacă sunt mai ieftine", () => {
  const cheapBad: Terms = { ...base, commission: 3, segregated: false };
  const rows = [base, cheapBad].map((t, i) => ({ item: { name: i ? "B" : "A", t }, cost: effectiveCost(t, sc), flags: redFlags(t), fair: fairTerms(t) }));
  const r = recommend(rows, (x) => x.name, (x) => x.t)!;
  assert.equal(r.best.item.name, "A");
  assert.match(r.why, /riscuri grave/);
});
