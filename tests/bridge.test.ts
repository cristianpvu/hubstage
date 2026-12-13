import { test, before } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

// Puntea AI fără rețea și fără Claude: un „worker” fals în același proces revendică joburile din coadă și răspunde.
const dir = mkdtempSync(path.join(tmpdir(), "hubstage-bridge-"));
process.env.HUBSTAGE_DB = path.join(dir, "test.db");
process.env.AI_PROVIDER = "bridge";
process.env.AI_BRIDGE_TIMEOUT_MS = "3000";

const { getDb } = await import("../src/server/db.ts");
const { seed } = await import("../src/server/seed.ts");
const { syncSource } = await import("../src/server/legal/sync.ts");
const { claimJob, completeJob } = await import("../src/server/ai-bridge.ts");
const { ask } = await import("../src/server/legal/ask.ts");

const LAW = `Lege de test pentru punte
Articolul 1
(1) Timbrul muzical se aplică asupra prețului biletelor de intrare la spectacolele muzicale.
(2) Cota timbrului muzical este de 5% din prețul biletului.
${"Text de umplutură pentru lungime. ".repeat(10)}`;

before(async () => {
  seed({ demo: true });
  const manual = path.resolve("data/legal/manual");
  mkdirSync(manual, { recursive: true });
  writeFileSync(path.join(manual, "test-punte.txt"), LAW);
  getDb().prepare(`INSERT OR REPLACE INTO legal_sources (id, title, kind, adapter, locator) VALUES ('test-punte', 'Lege punte', 'lege', 'manual', '{}')`).run();
  await syncSource("test-punte");
});

/** Worker fals: așteaptă un job și răspunde cu ce întoarce fn. */
async function fakeWorker(fn: (job: NonNullable<ReturnType<typeof claimJob>>) => unknown) {
  for (let i = 0; i < 50; i++) {
    const job = claimJob("test");
    if (job) return completeJob(job.id, { ok: true, data: fn(job), model: "claude-code-test" });
    await new Promise((r) => setTimeout(r, 50));
  }
  throw new Error("niciun job în coadă");
}

test("punte: răspunsul cu citat exact trece verificarea, ca la API", async () => {
  const [res] = await Promise.all([
    ask("cota timbrului muzical"),
    fakeWorker((job) => {
      const i = job.request.documents.findIndex((d) => d.text.includes("5% din prețul biletului"));
      assert.ok(i >= 0, "articolul ajunge la worker ca document");
      return { segments: [{ text: "Cota este de 5%.", citations: [{ document_index: i, cited_text: "Cota timbrului muzical este de 5% din prețul biletului." }] }] };
    }),
  ]);
  assert.equal(res.outcome, "raspuns");
  assert.ok(res.segments[0].citations[0].ok);
});

test("punte: un citat inventat respinge răspunsul", async () => {
  const [res] = await Promise.all([
    ask("cota timbrului muzical"),
    fakeWorker(() => ({ segments: [{ text: "Cota este de 2%.", citations: [{ document_index: 0, cited_text: "Cota timbrului muzical este de 2% din prețul biletului." }] }] })),
  ]);
  assert.equal(res.outcome, "citat_invalid");
});

test("punte: fără worker, cererea expiră cu mesaj clar", async () => {
  const res = await ask("cota timbrului muzical");
  assert.equal(res.outcome, "eroare");
  assert.match(res.message ?? "", /niciun worker/);
});

test("punte: limita abonamentului oprește cererile AI până la ora de resetare", async () => {
  const { pauseAi, aiPausedUntilTs } = await import("../src/server/ai-bridge.ts");
  const { aiAvailable } = await import("../src/server/ai.ts");
  pauseAi("Claude Code: You've hit your session limit · resets 11:59pm (Europe/Bucharest)");
  assert.ok(aiPausedUntilTs());
  assert.equal(aiAvailable(), false);
  const res = await ask("cota timbrului muzical");
  assert.equal(res.outcome, "fara_cheie");
  const { kvSet } = await import("../src/server/kv.ts");
  kvSet("ai.paused_until", "0");
  assert.equal(aiAvailable(), true);
});
