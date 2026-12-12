import { hostname } from "node:os";
import { getDb, json } from "../db.ts";
import { acquireLock, kvGet, kvSet } from "../kv.ts";
import { aiAvailable } from "../ai.ts";
import { syncDue, type SyncResult } from "./sync.ts";
import { checkFreshness, actLabel, ruleArticle, type LaterAct } from "./freshness.ts";
import { autoVerifyPending, type AutoVerifyResult } from "./autoverify.ts";
import { discover, type DiscoverResult } from "./discover.ts";
import { resolveRule } from "./rules.ts";
import { recordChange } from "./changes.ts";
import { refreshContacts } from "../contacts.ts";
import { planFilings } from "../filings/plan.ts";
import { checkCoverage } from "./coverage.ts";

// Ciclul juridic, rulat periodic (timer systemd, vezi deploy/). Un singur ciclu odată (blocaj în bază). Pașii:
//
//   1. sincronizare: sursele scadente, cu reîncercări și verificarea plauzibilității textului (sync.ts);
//   2. modificări neconsolidate: pentru fiecare sursă, actele în vigoare după ultima consolidare; regulile de pe
//      articolele atinse ies din calcule până când Portalul integrează modificarea (freshness.ts);
//   3. descoperire (o dată pe zi): acte noi relevante pe Portal → surse noi → reguli noi neverificate (discover.ts);
//   4. verificare automată pentru tot ce e neverificat / de reverificat (autoverify.ts);
//   5. audit final, în cod: fiecare regulă „verificat” trebuie să treacă resolveRule (citat literal în textul în
//      vigoare, versiunea potrivită); dacă nu, iese din calcule și apare în jurnal;
//   6–7. contactele instituțiilor (zilnic) și depunerile evenimentelor active;
//   8. harta acoperirii (coverage.ts): tot ce primește organizatorul trebuie să aibă sursă oficială la zi.
//
// Rezultatul fiecărui ciclu se păstrează (kv: legal.last_cycle) și se vede în /surse.

export type CycleSummary = {
  started: string; finished: string; ok: boolean; host: string;
  sync: SyncResult[]; amendments: { source: string; detail: string; rulesOut: string[] }[];
  discovery: DiscoverResult | { skipped: string }; verification: AutoVerifyResult[]; audit: { checked: number; removed: string[] };
  contacts?: { verified: number; total: number } | { skipped: string }; filings?: { events: number; ready: number };
  coverage?: { items: number; gaps: number };
  error?: string;
};

const DISCOVERY_EVERY_MS = 24 * 3600 * 1000;

export async function runCycle(opts: { forceSync?: boolean; forceDiscovery?: boolean; retryQueued?: boolean } = {}): Promise<CycleSummary | { locked: true }> {
  const holder = `${hostname()}-${process.pid}`;
  const release = acquireLock("legal-cycle", holder, 90 * 60 * 1000);
  if (!release) return { locked: true };
  const summary: CycleSummary = {
    started: new Date().toISOString(), finished: "", ok: true, host: holder, sync: [], amendments: [],
    discovery: { skipped: "" }, verification: [], audit: { checked: 0, removed: [] },
  };
  try {
    summary.sync = await syncDue(opts.forceSync);
    summary.amendments = await applyAmendments();

    const lastDiscovery = Number(kvGet("legal.last_discovery") ?? 0);
    if (!aiAvailable()) summary.discovery = { skipped: "AI oprit" };
    else if (!opts.forceDiscovery && Date.now() - lastDiscovery < DISCOVERY_EVERY_MS) summary.discovery = { skipped: "rulată în ultimele 24 h" };
    else {
      summary.discovery = await discover();
      kvSet("legal.last_discovery", String(Date.now()));
    }

    if (aiAvailable()) summary.verification = await autoVerifyPending({ includeQueued: opts.retryQueued });
    summary.audit = audit();

    // 6. Contactele instituțiilor, o dată pe zi (adresele de depunere se mai schimbă: ISU a trecut la depunere electronică).
    const lastContacts = Number(kvGet("contacts.last") ?? 0);
    if (aiAvailable() && Date.now() - lastContacts > DISCOVERY_EVERY_MS) {
      const r = await refreshContacts();
      summary.contacts = { verified: r.filter((c) => c.status === "verificat").length, total: r.length };
      kvSet("contacts.last", String(Date.now()));
    } else summary.contacts = { skipped: aiAvailable() ? "verificate în ultimele 24 h" : "AI oprit" };

    // 7. Depunerile evenimentelor active (fără AI): sume, termene și documente refăcute din datele de acum.
    const active = getDb().prepare("SELECT id FROM events WHERE starts_at >= date('now', '-60 days')").all() as { id: string }[];
    let ready = 0;
    for (const { id } of active) ready += (await planFilings(id)).filter((f) => f.status === "pregatit").length;
    summary.filings = { events: active.length, ready };

    // 8. Harta acoperirii: fiecare sumă, termen, aviz, depunere și adresă are o sursă oficială la zi? Golurile noi → jurnal.
    const cov = checkCoverage();
    summary.coverage = { items: cov.items.length, gaps: cov.gaps };
  } catch (e) {
    summary.ok = false;
    summary.error = e instanceof Error ? e.message : String(e);
    recordChange("eroare", `Ciclul juridic s-a oprit cu o eroare: ${summary.error}`);
  } finally {
    summary.finished = new Date().toISOString();
    summary.ok &&= !summary.sync.some((s) => s.outcome === "eroare");
    kvSet("legal.last_cycle", JSON.stringify(summary));
    release();
  }
  return summary;
}

/** Pasul 2: modificările în vigoare, încă neintegrate de Portal, scot din calcule regulile de pe articolele atinse. */
async function applyAmendments() {
  const db = getDb();
  const sources = db.prepare("SELECT s.id, s.title FROM legal_sources s JOIN legal_source_versions v ON v.source_id = s.id AND v.is_current = 1 WHERE s.adapter IN ('portal_legislativ','portal_link')").all() as { id: string; title: string }[];
  const out: { source: string; detail: string; rulesOut: string[] }[] = [];
  for (const s of sources) {
    const f = await checkFreshness(s.id, { noCache: true });
    for (const u of f.ok ? f.upcoming : []) noteOnce(u, s, "upcoming");
    if (f.ok) continue;
    const rules = db.prepare("SELECT id, source_ref, status FROM rules WHERE source_id = ? AND status IN ('verificat','propus')").all(s.id) as { id: string; source_ref: string | null; status: string }[];
    const touched = (r: { source_ref: string | null }) => {
      const art = ruleArticle(r.source_ref);
      // Fără articole cunoscute (la act sau la regulă) nu putem exclude nimic: scoatem regula, din prudență.
      return f.pending.length === 0 || f.pending.some((p) => !p.articles || art == null || p.articles.includes(art));
    };
    const out_ = rules.filter(touched);
    for (const r of out_) {
      db.prepare("UPDATE rules SET status = 'de_reverificat', verification = json_set(COALESCE(verification,'{}'), '$.motiv', ?), updated_at = datetime('now') WHERE id = ?")
        .run(`sursa are modificări încă neintegrate în textul oficial: ${f.detail}`, r.id);
      db.prepare("INSERT INTO rule_events (rule_id, actor, action, detail) VALUES (?, 'ciclu', 'invalidat', ?)").run(r.id, f.detail);
      if (r.status === "verificat") recordChange("regula_scoasa", `Regula „${r.id}” a ieșit din calcule până la consolidarea oficială: ${f.detail}`, { sourceId: s.id, ruleId: r.id });
    }
    for (const p of f.pending) noteOnce(p, s, "pending");
    out.push({ source: s.id, detail: f.detail, rulesOut: out_.map((r) => r.id) });
  }
  return out;
}

/** Un act modificator apare o singură dată în jurnal (după link), nu la fiecare ciclu. */
function noteOnce(l: LaterAct, s: { id: string; title: string }, kind: "pending" | "upcoming") {
  const db = getDb();
  const key = `${kind}:${l.act.linkHtml}`;
  if (db.prepare("SELECT 1 FROM legal_changes WHERE kind = 'modificare_neconsolidata' AND json_extract(detail, '$.key') = ?").get(key)) return;
  const arts = l.articles?.length ? ` (art. ${l.articles.join(", ")})` : "";
  recordChange(
    "modificare_neconsolidata",
    kind === "pending"
      ? `${s.title}: ${actLabel(l.act)} o modifică${arts}, dar Portalul nu a integrat-o încă în textul consolidat. Regulile atinse stau în afara calculelor până atunci.`
      : `${s.title}: ${actLabel(l.act)} o va modifica${arts}. Până la intrarea în vigoare, regulile actuale rămân valabile.`,
    { sourceId: s.id, detail: { key, link: l.act.linkHtml, titlu: l.act.titlu, articole: l.articles } },
  );
}

/** Pasul 5: ce e marcat verificat trebuie să treacă exact verificarea pe care o fac calculele. */
function audit() {
  const db = getDb();
  const verified = db.prepare("SELECT id FROM rules WHERE status = 'verificat'").all() as { id: string }[];
  const removed: string[] = [];
  for (const { id } of verified) {
    const r = resolveRule(id);
    if (r.ok) continue;
    removed.push(id);
    db.prepare("UPDATE rules SET status = 'de_reverificat', verification = json_set(COALESCE(verification,'{}'), '$.motiv', ?) WHERE id = ?").run(`auditul a găsit: ${r.gap}`, id);
    recordChange("regula_scoasa", `Auditul a scos regula „${id}” din calcule: ${r.gap}`, { ruleId: id });
  }
  return { checked: verified.length, removed };
}

export function lastCycle(): CycleSummary | null {
  return json<CycleSummary | null>(kvGet("legal.last_cycle"), null);
}
