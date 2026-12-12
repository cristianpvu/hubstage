import { seed } from "../src/server/seed.ts";
import { getDb } from "../src/server/db.ts";

seed();
const db = getDb();
const count = (t: string) => (db.prepare(`SELECT COUNT(*) n FROM ${t}`).get() as { n: number }).n;
console.log(`Bază inițializată: ${count("legal_sources")} surse, ${count("rules")} reguli, ${count("permit_types")} avize, ${count("events")} evenimente.`);
console.log("Pasul următor: npm run legal:sync (aduce textele oficiale de pe Portal Legislativ).");
