import { getDb } from "../src/server/db.ts";
import { proposeRule } from "../src/server/legal/propose.ts";

// npm run legal:propose            → caută citate pentru toate regulile neverificate / de reverificat
// npm run legal:propose -- tva.bilete.cota
const ids = process.argv.slice(2);
const todo = ids.length ? ids : (getDb().prepare("SELECT id FROM rules WHERE status IN ('neverificat','de_reverificat')").all() as { id: string }[]).map((r) => r.id);
for (const id of todo) {
  const r = await proposeRule(id);
  console.log(r.ok ? `propus     ${id}  ${r.ref}: "${r.quote.slice(0, 100)}"` : `negăsit    ${id}  ${r.reason}`);
}
console.log("\nPropunerile se confirmă de un om, în aplicație: /surse.");
