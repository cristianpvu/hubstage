import { seed } from "../src/server/seed.ts";
import { syncDue, syncSource } from "../src/server/legal/sync.ts";

// npm run legal:sync            → sursele scadente
// npm run legal:sync -- --all   → toate
// npm run legal:sync -- legea-35-1994
seed();
const args = process.argv.slice(2);
const ids = args.filter((a) => !a.startsWith("--"));
const results = ids.length ? await Promise.all(ids.map(syncSource)) : await syncDue(args.includes("--all"));
for (const r of results) console.log(`${r.outcome.padEnd(10)} ${r.source}${r.detail ? `  ${r.detail}` : ""}`);
if (!results.length) console.log("Nicio sursă scadentă. Folosește --all ca să le verifici pe toate acum.");
