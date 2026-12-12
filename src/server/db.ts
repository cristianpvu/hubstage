import { DatabaseSync } from "node:sqlite";
import { mkdirSync, readFileSync } from "node:fs";
import path from "node:path";

// O singură conexiune pe proces. node:sqlite e sincron, ceea ce la volumele noastre e mai simplu și mai rapid
// decât un pool. Schema se aplică la deschidere (CREATE ... IF NOT EXISTS), deci nu există pas de migrare separat.
let db: DatabaseSync | undefined;

export function getDb(): DatabaseSync {
  if (db) return db;
  const file = process.env.HUBSTAGE_DB
    ? path.resolve(/*turbopackIgnore: true*/ process.env.HUBSTAGE_DB)
    : path.join(process.cwd(), "data", "hubstage.db");
  mkdirSync(path.dirname(file), { recursive: true });
  db = new DatabaseSync(file);
  // busy_timeout: aplicația, scripturile (sync, verificare) și worker-ii scriu în aceeași bază; în loc să eșueze
  // imediat cu „database is locked”, o scriere așteaptă până la 10 s să se elibereze baza.
  db.exec("PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 10000;");
  db.exec(readFileSync(path.join(process.cwd(), "src", "server", "schema.sql"), "utf8"));
  // Coloane adăugate după prima versiune a schemei (CREATE TABLE IF NOT EXISTS nu le adaugă pe bazele existente).
  ensureColumn(db, "rules", "verification", "TEXT");
  ensureColumn(db, "rules", "presentation", "TEXT");
  ensureColumn(db, "legal_sources", "origin", "TEXT");
  ensureColumn(db, "events", "owner_id", "INTEGER");
  ensureColumn(db, "filings", "confirmation", "TEXT");
  ensureColumn(db, "filings", "simulated", "INTEGER");
  // Depunerile vechi fără perioadă (NULL) se dublau; le păstrăm doar pe cele cu perioadă explicită.
  db.exec("DELETE FROM filings WHERE period IS NULL");
  ensureColumn(db, "events", "venue_id", "TEXT REFERENCES venues(id)");
  // Canale de vânzare: platformă cunoscută, platformă adăugată de organizator sau vânzare proprie (casă, site, intrare).
  ensureColumn(db, "platforms", "kind", "TEXT NOT NULL DEFAULT 'platforma'");
  ensureColumn(db, "platforms", "owner_id", "INTEGER");
  ensureColumn(db, "platforms", "email", "TEXT");
  ensureColumn(db, "sales_lines", "currency", "TEXT NOT NULL DEFAULT 'RON'");
  ensureColumn(db, "payouts", "currency", "TEXT NOT NULL DEFAULT 'RON'");
  // Internațional: jurisdicția regulilor și a surselor, țara evenimentului.
  ensureColumn(db, "rules", "jurisdiction", "TEXT NOT NULL DEFAULT 'RO'");
  ensureColumn(db, "legal_sources", "jurisdiction", "TEXT NOT NULL DEFAULT 'RO'");
  ensureColumn(db, "events", "country", "TEXT NOT NULL DEFAULT 'RO'");
  // Brokerul v2: condițiile complete ale ofertelor.
  for (const [c, t] of [["payout_mode", "TEXT"], ["fee_payer", "TEXT"], ["rebate_pct", "REAL"], ["advance", "REAL"], ["advance_recoup", "TEXT"], ["exclusivity_pct", "REAL"], ["term_years", "REAL"], ["auto_renew", "INTEGER"], ["refund_liability", "TEXT"], ["chargeback", "TEXT"], ["data_export", "INTEGER"], ["segregated", "INTEGER"], ["countered_at", "TEXT"]]) ensureColumn(db, "offers", c, t);
  return db;
}

function ensureColumn(d: DatabaseSync, table: string, column: string, type: string) {
  const cols = d.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[];
  if (!cols.some((c) => c.name === column)) d.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${type}`);
}

/** Rulează fn într-o tranzacție; la orice excepție face rollback și o aruncă mai departe. */
export function tx<T>(fn: (db: DatabaseSync) => T): T {
  const d = getDb();
  d.exec("BEGIN");
  try {
    const out = fn(d);
    d.exec("COMMIT");
    return out;
  } catch (e) {
    d.exec("ROLLBACK");
    throw e;
  }
}

export function json<T>(s: unknown, fallback: T): T {
  if (typeof s !== "string" || !s) return fallback;
  try {
    return JSON.parse(s) as T;
  } catch {
    return fallback;
  }
}
