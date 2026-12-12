import { seed } from "../src/server/seed.ts";
import { getDb } from "../src/server/db.ts";
import { syncFx, yearsNeeded } from "../src/server/fx.ts";

seed();
const db = getDb();
const count = (t: string) => (db.prepare(`SELECT COUNT(*) n FROM ${t}`).get() as { n: number }).n;
// Cursurile BNR pentru vânzările în valută (cu rețea; fără ea, conversiile rămân goluri până la `npm run fx:sync`).
const fx = await syncFx([...new Set([new Date().getFullYear(), ...yearsNeeded()])]);
console.log(fx.errors.length ? `Cursuri BNR: ${fx.stored} salvate, ${fx.errors.length} erori (rulează npm run fx:sync mai târziu).` : `Cursuri BNR: ${fx.stored} salvate.`);
console.log(`Bază inițializată: ${count("legal_sources")} surse, ${count("rules")} reguli, ${count("permit_types")} avize, ${count("events")} evenimente.`);
console.log("Pasul următor: npm run legal:sync (aduce textele oficiale de pe Portal Legislativ).");
