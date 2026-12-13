// npm run seed  (local și pe server; se poate rula de oricâte ori, nu strică nimic)
//
// 1. Datele care nu aveau proprietar (le vedea orice cont) se împart: primul cont păstrează originalele, fiecare alt cont
//    existent primește o copie completă. După prima rulare nu mai există astfel de date, deci pasul nu mai face nimic.
// 2. Contul demo test@hubstage.com (parola abcd1234) primește evenimentele de pe eventbook.ro cu toate datele. Se refac
//    doar la o versiune nouă a datelor demo sau cu  npm run seed -- --demo  (atunci se șterg doar datele contului demo).
// Înainte de orice, o copie a bazei: data/backups/hubstage-<data și ora>.db.
import { mkdirSync } from "node:fs";
import path from "node:path";
import { seed } from "../src/server/seed.ts";
import { getDb } from "../src/server/db.ts";
import { claimSharedData } from "../src/server/tenancy.ts";
import { DEMO_ACCOUNT, demoAccountId, ensureDemoAccount } from "../src/server/demo-account.ts";

const db = getDb();
// Copia de siguranță, consistentă și cu baza deschisă (VACUUM INTO scrie o bază nouă, compactă).
const dir = path.join(process.cwd(), "data", "backups");
mkdirSync(dir, { recursive: true });
const backup = path.join(dir, `hubstage-${new Date().toISOString().replace(/[:.]/g, "-")}.db`);
db.exec(`VACUUM INTO '${backup.replace(/'/g, "''")}'`);
console.log(`Copie de siguranță: ${backup}`);

seed();

const before = demoAccountId(db);
const shared = claimSharedData(db, before ? [before] : []);
console.log(shared.events
  ? `Date fără proprietar: ${shared.events} evenimente, împărțite la ${shared.users} conturi (${shared.copies} copii).`
  : "Date fără proprietar: niciuna (deja împărțite).");

const demo = await ensureDemoAccount({ force: process.argv.includes("--demo") });
console.log(demo.seeded
  ? `Cont demo ${DEMO_ACCOUNT.email}: date refăcute, ${demo.events} evenimente.`
  : `Cont demo ${DEMO_ACCOUNT.email}: la zi (${demo.events} evenimente). Pentru a reface datele: npm run seed -- --demo`);
