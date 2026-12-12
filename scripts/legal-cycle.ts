import { seed } from "../src/server/seed.ts";
import { runCycle } from "../src/server/legal/cycle.ts";

// Ciclul juridic complet (sincronizare → modificări neconsolidate → descoperire → verificare automată → audit).
// Rulat de timerul systemd (deploy/hubstage-legal.timer). Manual:
//   npm run legal:cycle                 → ce e scadent
//   npm run legal:cycle -- --all        → sincronizează toate sursele acum
//   npm run legal:cycle -- --descoperire → rulează și descoperirea, chiar dacă a rulat azi
// Comutator: HUBSTAGE_LEGAL_CYCLE=off în .env.local (citit și de serviciul systemd) oprește ciclul fără sudo.
if (process.env.HUBSTAGE_LEGAL_CYCLE === "off") {
  console.log("Ciclul juridic e oprit (HUBSTAGE_LEGAL_CYCLE=off). Starea verificată vine din data/legal/verificate.json.");
  process.exit(0);
}
seed();
const args = process.argv.slice(2);
const t0 = Date.now();
const r = await runCycle({ forceSync: args.includes("--all"), forceDiscovery: args.includes("--descoperire") });
if ("locked" in r) {
  console.log("Un alt ciclu rulează deja; ies.");
  process.exit(0);
}
const line = (s: string) => console.log(s);
line(`Ciclu juridic ${r.ok ? "reușit" : "cu probleme"} în ${((Date.now() - t0) / 1000).toFixed(0)}s`);
for (const s of r.sync) line(`  sincronizare  ${s.outcome.padEnd(10)} ${s.source}${s.detail ? `  ${s.detail.slice(0, 160)}` : ""}`);
for (const a of r.amendments) line(`  modificări    ${a.source}: ${a.detail.slice(0, 200)}${a.rulesOut.length ? ` → scoase: ${a.rulesOut.join(", ")}` : ""}`);
if ("skipped" in r.discovery) line(`  descoperire   sărită (${r.discovery.skipped})`);
else line(`  descoperire   ${r.discovery.evaluated} acte evaluate, ${r.discovery.relevant} relevante, surse noi: ${r.discovery.registered.join(", ") || "—"}, reguli noi: ${r.discovery.rules.join(", ") || "—"}${r.discovery.errors.length ? `, erori: ${r.discovery.errors.length}` : ""}`);
for (const v of r.verification) line(`  verificare    ${v.status.padEnd(10)} ${v.ruleId}  ${v.reason.slice(0, 140)}`);
line(`  audit         ${r.audit.checked} reguli verificate${r.audit.removed.length ? `, scoase: ${r.audit.removed.join(", ")}` : ", toate în regulă"}`);
if (r.error) line(`  EROARE        ${r.error}`);
process.exit(r.ok ? 0 : 1);
