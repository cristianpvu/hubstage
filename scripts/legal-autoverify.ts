import { autoVerifyPending, autoVerifyRule } from "../src/server/legal/autoverify.ts";

// npm run legal:autoverify            → toate regulile neverificate / propuse / de reverificat
// npm run legal:autoverify -- id ...  → doar acestea
// npm run legal:autoverify -- --force id ...  → reia și reguli deja verificate (după o schimbare de prompt / formă)
import { getDb } from "../src/server/db.ts";
const force = process.argv.includes("--force");
const ids = process.argv.slice(2).filter((a) => !a.startsWith("--"));
if (force) for (const id of ids) getDb().prepare("UPDATE rules SET status = 'neverificat' WHERE id = ?").run(id);
const results = ids.length ? await Promise.all(ids.map(autoVerifyRule)) : await autoVerifyPending();
for (const r of results) console.log(`${r.status.padEnd(10)} ${r.ruleId.padEnd(28)} ${r.reason}`);
