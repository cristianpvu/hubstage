import { getDb, json } from "./db.ts";
import { kvGet, kvSet } from "./kv.ts";
import { locale, t as tr } from "../i18n.ts";

// Coada pentru puntea AI. Serverul pune un job și așteaptă; worker-ul de pe laptop îl revendică, îl rezolvă cu
// Claude Code și scrie rezultatul. Totul trece prin SQLite, deci merge și când cererea și worker-ul ajung în procese
// diferite. Un job nerevendicat în AI_BRIDGE_TIMEOUT_MS expiră, iar cererea primește o eroare clară („worker oprit”).

export type BridgeRequest = {
  system: string; documents: { title: string; text: string }[]; prompt: string; json_schema: unknown;
  attachments?: { name: string; media_type: string; data: string }[];
};
export type BridgeJob = { id: number; kind: string; request: BridgeRequest };
export type BridgeOutcome = { data: unknown; model?: string; usage?: unknown };

const timeoutMs = () => Number(process.env.AI_BRIDGE_TIMEOUT_MS || 240_000);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function runOnBridge(kind: string, request: BridgeRequest): Promise<BridgeOutcome> {
  const paused = aiPausedUntilTs();
  if (paused) throw new Error(`${tr("punte: limita abonamentului AI e atinsă; cererile se reiau după", "bridge: AI plan limit reached; requests resume after")} ${new Date(paused).toLocaleTimeString(locale(), { hour: "2-digit", minute: "2-digit" })}`);
  const db = getDb();
  const id = Number(db.prepare("INSERT INTO ai_jobs (kind, request) VALUES (?, ?)").run(kind, JSON.stringify(request)).lastInsertRowid);
  const deadline = Date.now() + timeoutMs();
  while (Date.now() < deadline) {
    const row = db.prepare("SELECT status, result, error, model, usage FROM ai_jobs WHERE id = ?").get(id) as
      | { status: string; result: string | null; error: string | null; model: string | null; usage: string | null }
      | undefined;
    if (row?.status === "done") return { data: json(row.result, null), model: row.model ?? undefined, usage: json(row.usage, undefined) };
    if (row?.status === "error") {
      const err = row.error ?? tr("eroare în worker", "worker error");
      // Limita abonamentului Claude Code: oprim toate cererile AI până la resetare (worker-ul trimite ora, dacă o știe).
      if (/session limit|usage limit|rate limit|limita abonamentului/i.test(err)) pauseAi(err);
      throw new Error(`${tr("punte", "bridge")}: ${err}`);
    }
    await sleep(400);
  }
  const st = db.prepare("SELECT status FROM ai_jobs WHERE id = ?").get(id) as { status: string };
  db.prepare("UPDATE ai_jobs SET status = 'expirat', finished_at = datetime('now') WHERE id = ? AND status IN ('queued','running')").run(id);
  throw new Error(st.status === "queued"
    ? tr("punte: niciun worker nu a preluat cererea (pornește npm run ai:bridge pe laptop)", "bridge: no worker picked up the request (run npm run ai:bridge on the laptop)")
    : tr("punte: worker-ul nu a terminat la timp", "bridge: the worker didn't finish in time"));
}

/** Revendică cel mai vechi job în așteptare (atomic). */
export function claimJob(worker: string): BridgeJob | null {
  const db = getDb();
  // Joburile mai vechi decât timeout-ul nu mai au pe nimeni care să le aștepte.
  db.prepare(`UPDATE ai_jobs SET status = 'expirat' WHERE status = 'queued' AND created_at < datetime('now', ?)`).run(`-${Math.ceil(timeoutMs() / 1000)} seconds`);
  const row = db
    .prepare(
      `UPDATE ai_jobs SET status = 'running', worker = ?, claimed_at = datetime('now')
       WHERE id = (SELECT id FROM ai_jobs WHERE status = 'queued' ORDER BY id LIMIT 1)
       RETURNING id, kind, request`,
    )
    .get(worker) as { id: number; kind: string; request: string } | undefined;
  return row ? { id: row.id, kind: row.kind, request: JSON.parse(row.request) } : null;
}

export function completeJob(id: number, r: { ok: true; data: unknown; model?: string; usage?: unknown } | { ok: false; error: string }) {
  const db = getDb();
  if (r.ok) {
    db.prepare(`UPDATE ai_jobs SET status = 'done', result = ?, model = ?, usage = ?, finished_at = datetime('now') WHERE id = ? AND status = 'running'`)
      .run(JSON.stringify(r.data), r.model ?? null, r.usage === undefined ? null : JSON.stringify(r.usage), id);
  } else {
    db.prepare(`UPDATE ai_jobs SET status = 'error', error = ?, finished_at = datetime('now') WHERE id = ? AND status = 'running'`).run(r.error, id);
  }
}

/**
 * Ultima dată când un worker a cerut de lucru. Stă în bază, nu în memorie: în Next.js endpoint-urile și paginile nu
 * împart starea modulelor. Scrierea e rărită la o dată la 5 s per worker.
 */
const lastWrite = new Map<string, number>();
export function markWorkerSeen(worker: string) {
  const now = Date.now();
  if (now - (lastWrite.get(worker) ?? 0) < 5_000) return;
  lastWrite.set(worker, now);
  getDb().prepare("INSERT INTO ai_workers (worker, last_seen) VALUES (?, datetime('now')) ON CONFLICT(worker) DO UPDATE SET last_seen = excluded.last_seen").run(worker);
}
export function workersOnline(withinSeconds = 60): string[] {
  return (getDb().prepare("SELECT worker FROM ai_workers WHERE last_seen > datetime('now', ?) ORDER BY worker").all(`-${withinSeconds} seconds`) as { worker: string }[]).map((r) => r.worker);
}

/** Oprește cererile AI până la ora de resetare din mesaj („resets 7:30pm”) sau, dacă nu o găsim, 30 de minute. */
export function pauseAi(message: string) {
  let until = Date.now() + 30 * 60 * 1000;
  const m = message.match(/resets\s+(\d{1,2})(?::(\d{2}))?\s*(am|pm)?/i);
  if (m) {
    let h = Number(m[1]) % 12 + (m[3]?.toLowerCase() === "pm" ? 12 : 0);
    if (!m[3] && Number(m[1]) > 12) h = Number(m[1]);
    const d = new Date(); d.setHours(h, Number(m[2] ?? 0), 0, 0);
    if (d.getTime() <= Date.now()) d.setDate(d.getDate() + 1);
    until = d.getTime();
  }
  kvSet("ai.paused_until", String(until));
  kvSet("ai.paused_reason", message.slice(0, 300));
}

export function aiPausedUntilTs(): number | null {
  const v = Number(kvGet("ai.paused_until") ?? 0);
  return v > Date.now() ? v : null;
}
