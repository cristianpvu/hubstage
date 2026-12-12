import { getDb } from "./db.ts";

export function kvGet(key: string): string | null {
  return (getDb().prepare("SELECT value FROM kv WHERE key = ?").get(key) as { value: string } | undefined)?.value ?? null;
}

export function kvSet(key: string, value: string) {
  getDb().prepare("INSERT INTO kv (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = datetime('now')").run(key, value);
}

/**
 * Blocaj cu expirare: un singur deținător pentru `name` până la `ttlMs`. Întoarce o funcție de eliberare, sau null
 * dacă altcineva îl ține. Expirarea protejează de un proces mort care n-a mai eliberat.
 */
export function acquireLock(name: string, holder: string, ttlMs: number): (() => void) | null {
  const db = getDb();
  const until = new Date(Date.now() + ttlMs).toISOString();
  const now = new Date().toISOString();
  const r = db.prepare(
    `INSERT INTO job_locks (name, holder, until) VALUES (?, ?, ?)
     ON CONFLICT(name) DO UPDATE SET holder = excluded.holder, until = excluded.until WHERE job_locks.until < ?`,
  ).run(name, holder, until, now);
  if (r.changes === 0) return null;
  return () => { db.prepare("DELETE FROM job_locks WHERE name = ? AND holder = ?").run(name, holder); };
}
