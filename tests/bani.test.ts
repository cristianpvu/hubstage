import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

const dir = mkdtempSync(path.join(tmpdir(), "hubstage-bani-"));
process.env.HUBSTAGE_DB = path.join(dir, "test.db");
const { getDb } = await import("../src/server/db.ts");
const { rates } = await import("../src/server/calc/bani.ts");

// Ratele: doar cele proprii rămân de încasat; BNPL și cardul sunt încasate integral; întârzierile și biletele inactive.
test("rate: de încasat, întârziate, bilete inactive, finanțatori", () => {
  const db = getDb();
  db.prepare("INSERT INTO platforms (id, name) VALUES ('p', 'P')").run();
  db.prepare("INSERT INTO events (id, name, starts_at, meta) VALUES ('e', 'E', '2027-03-01T20:00:00', '{}')").run();
  const ins = db.prepare("INSERT INTO installment_plans (event_id, platform_id, financer, tickets, total, schedule, status) VALUES ('e', 'p', ?, ?, ?, ?, ?)");
  const s = (paid: boolean[]) => JSON.stringify(paid.map((p, i) => ({ due: `2026-1${i}-15`, amount: 100, paid_on: p ? `2026-1${i}-15` : null })));
  ins.run("organizator", 1, 300, s([true, false, false]), "in_curs"); // a doua rată (15 nov) întârziată
  ins.run("organizator", 2, 300, s([true, true, true]), "achitat");
  ins.run("bnpl", 1, 300, s([false, false, false]), "achitat");
  ins.run("organizator", 1, 300, s([true, false, false]), "anulat");
  const r = rates("e", "2026-12-01");
  assert.equal(r.plans, 4);
  assert.equal(r.outstanding, 200);
  assert.equal(r.overdue, 1);
  assert.equal(r.overdueAmount, 100);
  assert.equal(r.toBlock, 1);
  assert.equal(r.defaulted, 1);
  assert.equal(r.byFinancer.bnpl.outstanding, 0);
});
