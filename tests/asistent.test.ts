import { test } from "node:test";
import assert from "node:assert/strict";
import { isLegal, retrieveGuide, sectionsFor } from "../src/server/asistent.ts";

// Asistentul: întrebările de lege merg la textele oficiale, cele despre platformă la ghid, cu secțiunea potrivită.
test("rutare: lege vs platformă", () => {
  assert.ok(isLegal("Când se plătește timbrul muzical?"));
  assert.ok(isLegal("Ce cotă de TVA au biletele?"));
  assert.ok(!isLegal("Cum import clienții de pe platforme?"));
  assert.ok(!isLegal("Cum adaug un eveniment dintr-un email?"));
});

test("ghid: secțiunea potrivită", () => {
  assert.equal(retrieveGuide("Cum import clienții de pe platforme?")[0]?.id, "marketing");
  assert.equal(retrieveGuide("Ce înseamnă Poți cheltui?")[0]?.id, "bani");
  assert.equal(retrieveGuide("Cum recuperez banii reținuți în plus?")[0]?.id, "decont");
  assert.equal(sectionsFor("/evenimente/x/simulator")[0]?.id, "simulator");
});
