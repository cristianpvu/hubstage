import { syncFx, yearsNeeded } from "../src/server/fx.ts";

// Aduce cursurile de referință BNR: ultimele 10 zile și arhiva anilor în care există vânzări sau viramente în valută.
const years = [...new Set([new Date().getFullYear(), ...yearsNeeded()])];
const r = await syncFx(years);
console.log(`Cursuri BNR: ${r.stored} salvate (ani: ${years.join(", ")}).`);
for (const e of r.errors) console.log(`  eroare: ${e}`);
