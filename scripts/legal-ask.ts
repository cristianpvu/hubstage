import { ask, retrieve } from "../src/server/legal/ask.ts";

// npm run legal:ask -- "Ce cotă are timbrul muzical?"
const q = process.argv.slice(2).join(" ").trim();
if (!q) { console.error('Folosire: npm run legal:ask -- "întrebarea"'); process.exit(1); }
const r = await ask(q);
console.log(`[${r.outcome}] ${r.message ?? ""}\n`);
for (const s of r.segments) {
  process.stdout.write(s.text);
  for (const c of s.citations) process.stdout.write(` [${c.ok ? "✓" : "✗"} ${c.sourceId} ${c.ref}]`);
}
console.log("\n\nArticole găsite:");
for (const h of retrieve(q)) console.log(`  ${h.source_id} ${h.ref}`);
