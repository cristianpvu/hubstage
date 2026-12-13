import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

process.env.HUBSTAGE_DB = path.join(mkdtempSync(path.join(tmpdir(), "hs-venues-")), "test.db");

const { seed } = await import("../src/server/seed.ts");
const { getEvent } = await import("../src/server/events.ts");
const { listVenues, zoneCapacities, seatsOf } = await import("../src/server/venues.ts");
const { metaOf, categorySales } = await import("../src/server/calc/sales.ts");

seed({ demo: true });

test("seed-ul încarcă sălile, cu capacitatea egală cu locurile din hartă", () => {
  const venues = listVenues();
  assert.ok(venues.length >= 4);
  for (const v of venues) assert.equal(v.capacity, seatsOf(v.zones).length);
});

test("evenimentele demo cu loc numerotat au categoriile egale cu zonele sălii", () => {
  for (const id of ["best-of-vienna", "gala-de-craciun", "om-la-luna", "simfonic-pop"]) {
    const e = getEvent(id)!;
    const v = listVenues().find((x) => x.id === e.venue_id);
    assert.ok(v, id);
    assert.equal(e.venue, v.name);
    assert.equal(e.capacity, v.capacity);
    assert.deepEqual(metaOf(e).categories?.map((c) => [c.name, c.capacity]), zoneCapacities(v.zones).map((z) => [z.name, z.capacity]));
    for (const c of categorySales(e)) assert.ok(c.sold <= c.capacity, `${id} ${c.name}`);
  }
});

test("evenimentele fără loc numerotat nu au sală", () => {
  for (const id of ["nopti-albe", "jazz-in-the-park", "jazz-toamna"]) assert.equal(getEvent(id)!.venue_id, null);
});
