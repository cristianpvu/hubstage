import { refreshContacts } from "../src/server/contacts.ts";
// npm run contacts            → toate instituțiile
// npm run contacts -- isu-bh  → doar acestea
const r = await refreshContacts(process.argv.slice(2));
for (const c of r) console.log(`${c.status.padEnd(10)} ${c.id.padEnd(10)} ${c.email ?? ""}  ${c.detail.slice(0, 140)}`);
