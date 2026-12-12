// Pentru dezvoltare: încarcă rapoartele din data/samples/ la Best of Vienna și rulează extragerea, fără UI.
//   AI_PROVIDER=bridge npm run try:extract   (cu un worker pornit pe același server)
import { copyFileSync, mkdirSync, readdirSync } from "node:fs";
import path from "node:path";
import { getDb } from "../src/server/db.ts";
import { seed } from "../src/server/seed.ts";
import { extractReport } from "../src/server/ingest/extract.ts";

seed();
const db = getDb();
const dir = path.resolve("data/uploads/best-of-vienna");
mkdirSync(dir, { recursive: true });
const KIND: Record<string, string> = { pdf: "pdf", xlsx: "xls", csv: "xls", png: "captura" };
for (const f of readdirSync("data/samples").filter((f) => !f.startsWith("_"))) {
  const platform = f.split("-")[0];
  const stored = `${Date.now()}-${f}`;
  copyFileSync(path.join("data/samples", f), path.join(dir, stored));
  const id = Number(db.prepare("INSERT INTO sales_reports (event_id, platform_id, source_kind, file_path, extraction) VALUES ('best-of-vienna', ?, ?, ?, ?)")
    .run(platform, KIND[f.split(".").pop()!], f, JSON.stringify({ pending: true, stored })).lastInsertRowid);
  const t0 = Date.now();
  await extractReport(id);
  const r = db.prepare("SELECT extraction FROM sales_reports WHERE id = ?").get(id) as { extraction: string };
  const ex = JSON.parse(r.extraction);
  console.log(`\n# ${f} (${((Date.now() - t0) / 1000).toFixed(1)}s) încredere ${ex.confidence ?? "-"}% ${ex.pending ? "· " + ex.note : ""}`);
  for (const fl of ex.fields ?? []) console.log(`  ${fl.sure ? "✓" : "!"} ${fl.label}: ${fl.value}${fl.options ? `  [opțiuni: ${fl.options.join(", ")}]` : ""}`);
  for (const l of db.prepare("SELECT category, unit_price, tickets, gross, commission, uncertain FROM sales_lines WHERE report_id = ?").all(id) as Record<string, unknown>[])
    console.log(`    ${l.category} · ${l.unit_price} × ${l.tickets} = ${l.gross} · comision ${l.commission} ${l.uncertain !== "[]" ? "· nesigur " + l.uncertain : ""}`);
}
