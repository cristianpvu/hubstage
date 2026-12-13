import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

const dir = mkdtempSync(path.join(tmpdir(), "hubstage-digest-"));
process.env.HUBSTAGE_DB = path.join(dir, "test.db");
const { isDue } = await import("../src/server/digest.ts");

// Rapoartele programate: lunea pentru cele săptămânale, o dată pe zi pentru cele zilnice, niciodată de două ori în aceeași zi.
test("rapoarte programate: când pleacă", () => {
  assert.equal(isDue({ email: "a@x.example", scope: "bilete" }, "2026-12-14"), true); // luni
  assert.equal(isDue({ email: "a@x.example", scope: "bilete" }, "2026-12-15"), false); // marți
  assert.equal(isDue({ email: "a@x.example", scope: "bilete", last: "2026-12-14" }, "2026-12-14"), false);
  assert.equal(isDue({ email: "a@x.example", scope: "bilete", freq: "zilnic" }, "2026-12-15"), true);
  assert.equal(isDue({ email: "a@x.example", scope: "bilete", freq: "zilnic", last: "2026-12-15" }, "2026-12-15"), false);
});
