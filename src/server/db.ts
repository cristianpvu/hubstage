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
  db.exec("PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;");
  db.exec(readFileSync(path.join(process.cwd(), "src", "server", "schema.sql"), "utf8"));
  return db;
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
