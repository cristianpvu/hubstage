import { exportSnapshot } from "../src/server/legal/snapshot.ts";
// Îngheață regulile verificate în data/legal/verificate.json (de comis în repo):  npm run legal:snapshot
console.log(`${exportSnapshot()} reguli verificate scrise în data/legal/verificate.json`);
