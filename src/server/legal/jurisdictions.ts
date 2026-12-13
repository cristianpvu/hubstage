import type { DatabaseSync } from "node:sqlite";
import { hostname } from "node:os";
import { getDb } from "../db.ts";
import { acquireLock } from "../kv.ts";
import { aiAvailable } from "../ai.ts";
import { resolveRule, type Provenance } from "./rules.ts";
import { syncSource } from "./sync.ts";
import { autoVerifyRule } from "./autoverify.ts";
import { recordChange } from "./changes.ts";
import { activateJurisdiction, activeJurisdictions, isEu, packFor, packs, type PackObligation } from "./jurisdiction-scope.ts";
import type { EventRow } from "../events.ts";
import { authorityName, countryLabel, ruleLabel } from "../../i18n-data.ts";
import { PREPARING } from "./rules.ts";
import { t } from "../../i18n.ts";

// Evenimente în altă țară: obligațiile vin din pachetul țării (data/legal/jurisdictii), ca reguli cu jurisdicție.
// Aceeași regulă ca pentru România: o valoare intră în calcule doar verificată pe citatul literal din sursa oficială;
// până atunci organizatorul vede „în pregătire”, fără jargonul verificării.

export { packs, packFor, isEu, activeJurisdictions } from "./jurisdiction-scope.ts";

/** Încarcă sursele și obligațiile pachetelor în registru (apelat din seed). Nu suprascrie munca de verificare. */
export function seedPacks(db: DatabaseSync) {
  const src = db.prepare(
    `INSERT INTO legal_sources (id, title, kind, issuer, adapter, locator, official_url, topics, check_every_h, jurisdiction)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET title = excluded.title, kind = excluded.kind, issuer = excluded.issuer, adapter = excluded.adapter,
       locator = excluded.locator, topics = excluded.topics, check_every_h = excluded.check_every_h, jurisdiction = excluded.jurisdiction,
       official_url = COALESCE(legal_sources.official_url, excluded.official_url)`,
  );
  const rule = db.prepare(
    `INSERT INTO rules (id, domain, label, kind, value, applies_when, source_id, note, presentation, jurisdiction)
     VALUES (?, 'international', ?, ?, NULL, '{}', ?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET label = excluded.label, note = excluded.note, presentation = excluded.presentation,
       jurisdiction = excluded.jurisdiction,
       kind = CASE WHEN rules.status = 'verificat' THEN rules.kind ELSE excluded.kind END,
       source_id = CASE WHEN rules.status <> 'verificat' THEN excluded.source_id ELSE rules.source_id END`,
  );
  for (const p of packs().values()) {
    for (const s of p.surse) {
      src.run(s.id, s.title, s.kind, s.issuer ?? null, s.adapter, JSON.stringify(s.locator), s.official_url ?? null,
        JSON.stringify(s.topics ?? []), s.check_every_h ?? 168, p.tara);
    }
    for (const o of p.obligatii) {
      rule.run(o.id, o.label, o.kind, o.source_id ?? null, o.note ?? null,
        JSON.stringify({ obligatie: o.tip, autoritate: o.autoritate ?? null }), p.tara);
    }
  }
}

export const countryOf = (e: Pick<EventRow, "country">): string => (e.country || "RO").toUpperCase();
export const countryName = (cc: string) => countryLabel(cc, packFor(cc)?.nume);

export type ObligationView = {
  id: string; tip: PackObligation["tip"]; label: string; authority: string | null; jurisdiction: string;
  ok: boolean; value: Record<string, unknown> | null; from: Provenance | null; gap: string | null;
  source: { title: string; url: string | null } | null;
};

/** Obligațiile unei țări (plus cele UE pentru statele membre), cu starea fiecăreia. */
export function obligationsFor(cc: string, on?: string): ObligationView[] {
  const db = getDb();
  const codes = [cc, ...(isEu(cc) && cc !== "EU" ? ["EU"] : [])];
  const out: ObligationView[] = [];
  for (const code of codes) {
    const p = packFor(code);
    if (!p) continue;
    for (const o of p.obligatii) {
      const r = resolveRule<Record<string, unknown>>(o.id, on);
      const s = o.source_id ? db.prepare("SELECT title, official_url FROM legal_sources WHERE id = ?").get(o.source_id) as { title: string; official_url: string | null } | undefined : undefined;
      out.push({
        id: o.id, tip: o.tip, label: ruleLabel(o.id, o.label), authority: authorityName(o.autoritate), jurisdiction: code,
        ok: r.ok, value: r.ok ? r.value : null, from: r.ok ? r.from : null,
        gap: r.ok ? null : o.source_id ? r.gap : PREPARING(),
        source: s ? { title: s.title, url: s.official_url } : null,
      });
    }
  }
  return out;
}

export type PrepareResult = { cc: string; started: boolean; reason: string };

/**
 * „Pregătește acum”: activează pachetul țării (intră în ciclul juridic) și, dacă ciclul și AI-ul sunt pornite, aduce
 * acum sursele oficiale și verifică obligațiile (citat literal, doi cititori). Cu ciclul oprit
 * (HUBSTAGE_LEGAL_CYCLE=off) sau AI-ul în pauză, cererea rămâne în jurnal și se face la următoarea rulare.
 */
export function prepareJurisdiction(cc: string): PrepareResult {
  const code = cc.toUpperCase();
  const p = packFor(code);
  if (!p) return { cc: code, started: false, reason: t("nu avem încă un pachet pentru această țară", "we don't cover this country yet") };
  activateJurisdiction(code);
  const missing = p.obligatii.filter((o) => !o.source_id).length;
  recordChange("gol_acoperire", `Obligațiile pentru ${p.nume} cerute pentru un eveniment${missing ? `: ${missing} fără sursă oficială încă` : ""}.`, { detail: { tara: code } });
  if (process.env.HUBSTAGE_LEGAL_CYCLE === "off") return { cc: code, started: false, reason: t("programat pentru următoarea verificare a surselor", "scheduled for the next source check") };
  if (!aiAvailable()) return { cc: code, started: false, reason: t("programat: verificarea automată e în pauză", "scheduled: automatic checking is paused") };
  const release = acquireLock(`legal-pack-${code}`, `${hostname()}-${process.pid}`, 60 * 60 * 1000);
  if (!release) return { cc: code, started: false, reason: t("deja în lucru", "already in progress") };
  void (async () => {
    try {
      const codes = [code, ...(p.ue ? ["EU"] : [])];
      const db = getDb();
      const sources = db.prepare(`SELECT id FROM legal_sources WHERE jurisdiction IN (${codes.map(() => "?").join(",")})`).all(...codes) as { id: string }[];
      for (const s of sources) await syncSource(s.id);
      const rules = db.prepare(`SELECT id FROM rules WHERE jurisdiction IN (${codes.map(() => "?").join(",")}) AND status <> 'verificat' AND source_id IS NOT NULL`).all(...codes) as { id: string }[];
      for (const r of rules) await autoVerifyRule(r.id).catch(() => null);
    } finally {
      release();
    }
  })();
  return { cc: code, started: true, reason: t("sursele oficiale se aduc și se verifică acum", "the official sources are being fetched and checked now") };
}
