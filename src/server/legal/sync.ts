import { readFileSync, existsSync } from "node:fs";
import path from "node:path";
import { getDb, tx, json } from "../db.ts";
import { fetchAct, fetchConsolidated } from "./portal-legislativ.ts";
import { chunkByArticle, containsQuote, htmlToText, normalize, sha256 } from "./text.ts";
import { recordChange } from "./changes.ts";
import { CHUNKER_VERSION } from "./text.ts";
import { kvGet, kvSet } from "../kv.ts";
import { jurisdictionSql } from "./jurisdiction-scope.ts";

// Sincronizarea cu realitatea: pentru fiecare sursă din registru aducem textul oficial actual, îl comparăm (hash) cu
// ultima versiune și, dacă s-a schimbat, salvăm versiunea nouă, o reindexăm și verificăm fiecare regulă sprijinită pe
// ea. O regulă al cărei citat nu se mai găsește literal în textul nou iese imediat din calcule (de_reverificat).

type SourceRow = { id: string; title: string; adapter: string; locator: string; check_every_h: number };
type Fetched = { text: string; inForceFrom?: string; officialUrl?: string };

export type SyncResult = { source: string; outcome: "neschimbat" | "schimbat" | "nou" | "eroare" | "suspect"; detail?: string };

// Portalul răspunde uneori lent sau cu 5xx: reîncercăm de 3 ori, cu pauze crescânde. O eroare de identificare
// (alt număr de acte decât 1) nu se reîncearcă: nu e trecătoare.
async function withRetry<T>(fn: () => Promise<T>, attempts = 3): Promise<T> {
  let last: unknown;
  for (let i = 0; i < attempts; i++) {
    try {
      return await fn();
    } catch (e) {
      last = e;
      if (e instanceof Error && /acte potrivite|nu conține articole|adaptor necunoscut|lipsește/.test(e.message)) throw e;
      if (i < attempts - 1) await new Promise((r) => setTimeout(r, 2000 * 3 ** i));
    }
  }
  throw last;
}

const articleSet = (text: string) => new Set(chunkByArticle(text).map((c) => c.ref.split(" alin.")[0]).filter((r) => r !== "preambul"));

/** Diferența pe articole între două versiuni: ce s-a schimbat, ce a apărut, ce a dispărut. */
export function articleDiff(oldText: string, newText: string) {
  const byRef = (text: string) => {
    const m = new Map<string, string>();
    for (const c of chunkByArticle(text)) { const ref = c.ref.split(" alin.")[0]; m.set(ref, (m.get(ref) ?? "") + c.text); }
    return m;
  };
  const a = byRef(oldText), b = byRef(newText);
  const changed = [...b.keys()].filter((k) => a.has(k) && a.get(k) !== b.get(k) && k !== "preambul");
  const added = [...b.keys()].filter((k) => !a.has(k));
  const removed = [...a.keys()].filter((k) => !b.has(k));
  return { changed, added, removed };
}

/**
 * Textul nou e plauzibil față de cel vechi? Un text cu mult mai puține articole sau mult mai scurt e aproape sigur
 * o citire stricată (pagina Portalului s-a schimbat, a venit trunchiată), nu o lege nouă: nu îl salvăm.
 */
export function plausible(oldText: string, newText: string): string | null {
  const oa = articleSet(oldText).size, na = articleSet(newText).size;
  if (oa >= 5 && na < oa * 0.7) return `textul nou are ${na} articole față de ${oa}`;
  if (oldText.length > 5000 && newText.length < oldText.length * 0.6) return `textul nou are ${newText.length} caractere față de ${oldText.length}`;
  return null;
}

async function fetchSource(s: SourceRow): Promise<Fetched> {
  const loc = json<Record<string, unknown>>(s.locator, {});
  switch (s.adapter) {
    case "portal_legislativ": {
      const act = await fetchAct({ tip: String(loc.tip), numar: Number(loc.numar), an: Number(loc.an), urmeazaActulAprobat: loc.urmeaza_actul_aprobat === true, titluContine: typeof loc.titlu_contine === "string" ? loc.titlu_contine : undefined, urmeaza: Array.isArray(loc.urmeaza) ? (loc.urmeaza as string[]) : undefined });
      // inForceFrom = data consolidării oficiale pe care o avem (forma „la zi” a Portalului).
      return { text: act.text, inForceFrom: act.consolidatedOn ?? (act.dataVigoare || undefined), officialUrl: act.url };
    }
    case "portal_link": {
      // Act găsit de descoperire: îl aducem după linkul exact de pe Portal (merge și pentru acte fără număr).
      let page = await fetchConsolidated(String(loc.url));
      // urmeaza: documente legate, după etichetă (ex. hotărârea arbitrală → „METODOLOGIA”, cu tabelele de cote)
      for (const label of Array.isArray(loc.urmeaza) ? (loc.urmeaza as string[]) : []) {
        const next = page.refs.find((r) => r.label.toUpperCase() === label.toUpperCase());
        if (!next) throw new Error(`pagina ${page.url} nu are documentul legat „${label}”`);
        page = await fetchConsolidated(next.url);
      }
      if (page.articles < 1 && page.text.length < 500) throw new Error(`pagina ${loc.url} nu conține textul actului`);
      return { text: page.text, inForceFrom: page.consolidatedOn, officialUrl: page.url };
    }
    case "http": {
      const res = await fetch(String(loc.url), { signal: AbortSignal.timeout(30_000) });
      if (!res.ok) throw new Error(`HTTP ${res.status} la ${loc.url}`);
      return { text: htmlToText(await res.text()) };
    }
    case "manual": {
      // Pentru surse fără API (metodologii ORDA în PDF, ghiduri ISU): un om pune textul oficial în data/legal/manual/.
      const file = path.resolve("data/legal/manual", `${s.id}.txt`);
      if (!existsSync(file)) throw new Error(`lipsește ${path.relative(process.cwd(), file)} (text oficial adus de mână)`);
      return { text: readFileSync(file, "utf8") };
    }
    default:
      throw new Error(`adaptor necunoscut: ${s.adapter}`);
  }
}

export async function syncSource(sourceId: string): Promise<SyncResult> {
  const db = getDb();
  const s = db.prepare("SELECT * FROM legal_sources WHERE id = ?").get(sourceId) as SourceRow | undefined;
  if (!s) return { source: sourceId, outcome: "eroare", detail: "sursă inexistentă în registru" };

  let fetched: Fetched;
  try {
    fetched = await withRetry(() => fetchSource(s));
  } catch (e) {
    const detail = e instanceof Error ? e.message : String(e);
    db.prepare("INSERT INTO legal_sync_runs (source_id, outcome, detail) VALUES (?, 'eroare', ?)").run(s.id, detail);
    return { source: s.id, outcome: "eroare", detail };
  }

  if (fetched.officialUrl) {
    // Linkul oficial vine de la Portal, nu e scris de noi: așa nu putem trimite organizatorul spre un act greșit.
    db.prepare("UPDATE legal_sources SET official_url = ? WHERE id = ? AND official_url IS NULL").run(fetched.officialUrl, s.id);
  }
  const text = normalize(fetched.text);
  if (text.length < 200) {
    const detail = `text suspect de scurt (${text.length} caractere), nu îl salvăm`;
    db.prepare("INSERT INTO legal_sync_runs (source_id, outcome, detail) VALUES (?, 'eroare', ?)").run(s.id, detail);
    return { source: s.id, outcome: "eroare", detail };
  }
  const hash = sha256(text);
  const current = db
    .prepare("SELECT id, content_hash, text FROM legal_source_versions WHERE source_id = ? AND is_current = 1")
    .get(s.id) as { id: number; content_hash: string; text: string } | undefined;

  if (current?.content_hash === hash) {
    // Același text, dar data consolidării e metadată și se poate corecta fără versiune nouă.
    if (fetched.inForceFrom) db.prepare("UPDATE legal_source_versions SET in_force_from = ? WHERE id = ?").run(fetched.inForceFrom, current.id);
    db.prepare("INSERT INTO legal_sync_runs (source_id, outcome, version_id) VALUES (?, 'neschimbat', ?)").run(s.id, current.id);
    return { source: s.id, outcome: "neschimbat" };
  }

  if (current) {
    const bad = plausible(current.text, text);
    if (bad) {
      const detail = `text suspect (${bad}); păstrăm versiunea curentă`;
      db.prepare("INSERT INTO legal_sync_runs (source_id, outcome, detail, version_id) VALUES (?, 'suspect', ?, ?)").run(s.id, detail, current.id);
      recordChange("sincronizare_suspecta", `${s.title}: ${detail}`, { sourceId: s.id });
      return { source: s.id, outcome: "suspect", detail };
    }
  }
  const diff = current ? articleDiff(current.text, text) : null;

  return tx((db) => {
    db.prepare("UPDATE legal_source_versions SET is_current = 0 WHERE source_id = ?").run(s.id);
    const ins = db
      .prepare("INSERT INTO legal_source_versions (source_id, content_hash, text, in_force_from) VALUES (?, ?, ?, ?)")
      .run(s.id, hash, text, fetched.inForceFrom ?? null);
    const versionId = Number(ins.lastInsertRowid);

    // Indexul de căutare conține doar versiunea curentă: un răspuns nu se poate sprijini pe un text abrogat.
    db.prepare("DELETE FROM legal_chunks_fts WHERE source_id = ?").run(s.id);
    const addChunk = db.prepare("INSERT INTO legal_chunks (version_id, source_id, ref, text) VALUES (?, ?, ?, ?)");
    const addFts = db.prepare("INSERT INTO legal_chunks_fts (text, ref, source_id, chunk_id) VALUES (?, ?, ?, ?)");
    for (const c of chunkByArticle(text)) {
      const id = Number(addChunk.run(versionId, s.id, c.ref, c.text).lastInsertRowid);
      addFts.run(c.text, c.ref, s.id, id);
    }

    const changes = recheckRules(s.id, versionId, text);
    const outcome = current ? "schimbat" : "nou";
    const what = diff ? [diff.changed.length && `modificate: ${diff.changed.slice(0, 12).join(", ")}${diff.changed.length > 12 ? "…" : ""}`, diff.added.length && `noi: ${diff.added.slice(0, 8).join(", ")}`, diff.removed.length && `eliminate: ${diff.removed.slice(0, 8).join(", ")}`].filter(Boolean).join("; ") : "";
    const detail = current ? `versiune nouă (${what || "doar formă"}); ${changes}` : "prima versiune";
    if (current) recordChange("text_schimbat", `${s.title}: textul oficial s-a schimbat (${what || "modificări de formă"}). ${changes}.`, { sourceId: s.id, detail: diff });
    db.prepare("INSERT INTO legal_sync_runs (source_id, outcome, detail, version_id) VALUES (?, ?, ?, ?)").run(s.id, outcome, detail, versionId);
    return { source: s.id, outcome, detail } as SyncResult;
  });
}

/** Re-verifică regulile sprijinite pe o sursă după o versiune nouă. Întoarce un rezumat pentru jurnal. */
function recheckRules(sourceId: string, versionId: number, text: string): string {
  const db = getDb();
  const rules = db
    .prepare("SELECT id, status, quote FROM rules WHERE source_id = ? AND status IN ('verificat', 'propus')")
    .all(sourceId) as { id: string; status: string; quote: string | null }[];
  let kept = 0, invalid = 0;
  for (const r of rules) {
    if (r.quote && containsQuote(text, r.quote)) {
      // Citatul e încă acolo, literal. Regula rămâne în vigoare, legată de versiunea nouă; schimbarea se vede în jurnal.
      db.prepare("UPDATE rules SET verified_on_version = ?, updated_at = datetime('now') WHERE id = ?").run(versionId, r.id);
      db.prepare("INSERT INTO rule_events (rule_id, actor, action, detail) VALUES (?, 'sync', 'citat_regasit', ?)")
        .run(r.id, `sursa ${sourceId} s-a schimbat; citatul se regăsește literal în versiunea ${versionId}`);
      kept++;
    } else {
      db.prepare("UPDATE rules SET status = 'de_reverificat', updated_at = datetime('now') WHERE id = ?").run(r.id);
      db.prepare("INSERT INTO rule_events (rule_id, actor, action, detail) VALUES (?, 'sync', 'invalidat', ?)")
        .run(r.id, `sursa ${sourceId} s-a schimbat și citatul nu se mai găsește; regula iese din calcule`);
      if (r.status === "verificat") recordChange("regula_scoasa", `Regula „${r.id}” a ieșit din calcule: legea s-a schimbat și citatul nu se mai găsește. Se reverifică automat.`, { sourceId, ruleId: r.id });
      invalid++;
    }
  }
  return `${kept} reguli confirmate de citat, ${invalid} scoase din calcule`;
}

/** Sincronizează sursele scadente (sau toate, cu force). */
export async function syncDue(force = false): Promise<SyncResult[]> {
  reindexIfNeeded();
  const db = getDb();
  const due = db
    .prepare(
      `SELECT s.id FROM legal_sources s
       LEFT JOIN (SELECT source_id, MAX(started_at) last FROM legal_sync_runs GROUP BY source_id) r ON r.source_id = s.id
       WHERE ${jurisdictionSql("s.jurisdiction")} AND (? OR r.last IS NULL OR r.last < datetime('now', '-' || s.check_every_h || ' hours'))`,
    )
    .all(force ? 1 : 0) as { id: string }[];
  const out: SyncResult[] = [];
  for (const { id } of due) out.push(await syncSource(id)); // pe rând: serviciul public nu trebuie încărcat
  return out;
}

/**
 * Reindexează versiunile curente când s-a schimbat felul în care tăiem textele (CHUNKER_VERSION), fără să aștepte
 * ca legea să se schimbe. Rulează la fiecare sincronizare; nu face nimic dacă indexul e deja la zi.
 */
export function reindexIfNeeded(force = false): number {
  if (!force && Number(kvGet("legal.chunker_version") ?? 0) === CHUNKER_VERSION) return 0;
  const db = getDb();
  const versions = db.prepare("SELECT id, source_id, text FROM legal_source_versions WHERE is_current = 1").all() as { id: number; source_id: string; text: string }[];
  tx((db) => {
    for (const v of versions) {
      db.prepare("DELETE FROM legal_chunks_fts WHERE source_id = ?").run(v.source_id);
      db.prepare("DELETE FROM legal_chunks WHERE version_id = ?").run(v.id);
      const addChunk = db.prepare("INSERT INTO legal_chunks (version_id, source_id, ref, text) VALUES (?, ?, ?, ?)");
      const addFts = db.prepare("INSERT INTO legal_chunks_fts (text, ref, source_id, chunk_id) VALUES (?, ?, ?, ?)");
      for (const c of chunkByArticle(v.text)) {
        const id = Number(addChunk.run(v.id, v.source_id, c.ref, c.text).lastInsertRowid);
        addFts.run(c.text, c.ref, v.source_id, id);
      }
    }
  });
  kvSet("legal.chunker_version", String(CHUNKER_VERSION));
  return versions.length;
}
