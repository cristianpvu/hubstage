// Harta acoperirii cu surse oficiale, în terminal: npx tsx scripts/coverage.ts
import { computeCoverage } from "../src/server/legal/coverage.ts";
const c = computeCoverage();
console.log("goluri", c.gaps, "/", c.items.length);
for (const i of c.items) if (!i.ok) console.log(`- [${i.area}] ${i.label}: ${i.detail}`);
