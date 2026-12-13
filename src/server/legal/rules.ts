import { getDb, json } from "../db.ts";
import { comparable, containsQuote, quoteIn } from "./text.ts";
import { t } from "../../i18n.ts";
import { dateRo } from "../../components/format.ts";
import { authorityName, declarationName } from "../../i18n-data.ts";

// Textul unei versiuni de lege nu se mai schimbă după ce e salvat (o modificare = versiune nouă), așa că forma lui
// normalizată se calculează o singură dată pe proces. Fără asta, fiecare citire de regulă normaliza din nou tot actul.
const hayCache = new Map<number, string>();
function hayOf(versionId: number): string {
  let hay = hayCache.get(versionId);
  if (hay === undefined) {
    const row = getDb().prepare("SELECT text FROM legal_source_versions WHERE id = ?").get(versionId) as { text: string } | undefined;
    hay = comparable(row?.text ?? "");
    if (hayCache.size > 64) hayCache.clear();
    hayCache.set(versionId, hay);
  }
  return hay;
}

// Regulile sunt date, nu cod: cote, termene, cerințe. Orice calcul cere o regulă prin resolveRule() și primește fie
// valoarea împreună cu sursa ei, fie un gol cu motivul. Nu există valori implicite ascunse în cod.

export type RuleRow = {
  id: string; domain: string; label: string; kind: string; value: string | null; applies_when: string;
  source_id: string | null; source_ref: string | null; quote: string | null; verified_on_version: number | null;
  status: "neverificat" | "propus" | "verificat" | "de_reverificat"; verified_by: string | null; verified_at: string | null;
  valid_from: string | null; valid_to: string | null; note: string | null; verification: string | null; presentation: string | null; updated_at: string;
};

export type Presentation = { declaratie?: string | string[]; autoritate?: string; ordine?: number; eticheta?: string };

/**
 * Taxele (cote și sume fixe) care formează declarații, în ordinea de afișare. Vin din reguli, nu din cod: o taxă
 * nouă (adăugată în registru sau descoperită automat) apare singură în Declarații, Chitanță și Simulator.
 * TVA-ul are calcul propriu (baza fără TVA), deci nu e în listă.
 */
export function declarationRules(): { declId: string; ruleId: string; label: string; authority: string }[] {
  const rows = getDb().prepare(
    "SELECT id, label, presentation FROM rules WHERE domain = 'declaratii' AND kind IN ('cota','suma_fixa') AND presentation IS NOT NULL",
  ).all() as { id: string; label: string; presentation: string }[];
  return rows
    .map((r) => ({ r, p: json<Presentation>(r.presentation, {}) }))
    .filter(({ p }) => typeof p.declaratie === "string" && p.declaratie !== "tva")
    .sort((a, b) => (a.p.ordine ?? 999) - (b.p.ordine ?? 999) || a.r.id.localeCompare(b.r.id))
    .map(({ r, p }) => ({ declId: p.declaratie as string, ruleId: r.id, label: declarationName(p.declaratie as string, p.eticheta ?? shortLabel(r.label)), authority: authorityName(p.autoritate) ?? "" }));
}

/** Regula de termen a unei declarații (kind = termen, aceeași declarație în prezentare). */
export function deadlineRuleFor(declId: string): string | null {
  const rows = getDb().prepare("SELECT id, presentation FROM rules WHERE kind = 'termen' AND presentation IS NOT NULL").all() as { id: string; presentation: string }[];
  return rows.find((r) => { const d = json<Presentation>(r.presentation, {}).declaratie; return Array.isArray(d) ? d.includes(declId) : d === declId; })?.id ?? null;
}

const shortLabel = (l: string) => l.replace(/^Remunerația\s+/i, "").replace(/\s*\(.*\)\s*$/, "").replace(/^Timbrul/, "Timbru");

export type Provenance = {
  ruleId: string; label: string; sourceId: string; sourceTitle: string; sourceRef: string | null;
  officialUrl: string | null; quote: string; verifiedBy: string; verifiedAt: string; versionId: number;
  /** Tipurile de eveniment la care se aplică (din citat); gol = toate. */
  appliesTo: string[];
};

/** Se aplică regula la un tip de eveniment? Fără domeniu în regulă: da. */
export function appliesTo(from: Pick<Provenance, "appliesTo">, kind: string | undefined): boolean {
  return !from.appliesTo.length || from.appliesTo.includes("toate") || (kind != null && from.appliesTo.includes(kind));
}

/** Mesajul neutru pentru o regulă încă nefinalizată: nu e o problemă a organizatorului. */
export const PREPARING = () => t("în pregătire: echipa HubStage o completează din sursa oficială, nu ai nimic de făcut", "being prepared: the HubStage team is completing it from the official source, nothing for you to do");

export type Resolved<T> = { ok: true; value: T; from: Provenance } | { ok: false; ruleId: string; label: string; gap: string };

/** Valoarea unei reguli, doar dacă e verificată pe versiunea curentă a sursei și e în vigoare la data cerută. */
export function resolveRule<T = Record<string, unknown>>(id: string, on: string = today()): Resolved<T> {
  const db = getDb();
  const r = db.prepare("SELECT * FROM rules WHERE id = ?").get(id) as RuleRow | undefined;
  // Regula încă neadusă în registru (ex. pachetul unei țări neactivat): pentru organizator e tot „în pregătire”.
  if (!r) return { ok: false, ruleId: id, label: id, gap: PREPARING() };
  const fail = (gap: string): Resolved<T> => ({ ok: false, ruleId: id, label: r.label, gap });

  // Golurile le vede organizatorul: mesaje neutre, fără detaliile verificării (motivul exact e în Surse, pentru echipă).
  if (r.status === "neverificat" || r.status === "propus") return fail(PREPARING());
  if (r.status === "de_reverificat") return fail(t("legea s-a modificat recent; valoarea nouă se completează din textul oficial", "the law changed recently; the new value is being filled in from the official text"));
  if (!r.source_id || !r.quote || !r.verified_on_version || !r.verified_by || !r.verified_at) {
    return fail(t("e marcată verificată, dar îi lipsește sursa, citatul sau verificatorul", "it's marked verified but is missing its source, quote or verifier"));
  }
  if (r.valid_from && on < r.valid_from) return fail(t(`intră în vigoare abia pe ${dateRo(r.valid_from)}`, `only takes effect on ${dateRo(r.valid_from)}`));
  if (r.valid_to && on > r.valid_to) return fail(t(`nu mai e în vigoare din ${dateRo(r.valid_to)}`, `no longer in force since ${dateRo(r.valid_to)}`));

  const src = db
    .prepare(
      `SELECT s.title, s.official_url, v.id AS version_id FROM legal_sources s
       JOIN legal_source_versions v ON v.source_id = s.id AND v.is_current = 1 WHERE s.id = ?`,
    )
    .get(r.source_id) as { title: string; official_url: string | null; version_id: number } | undefined;
  if (!src) return fail(t("sursa nu a fost încă sincronizată", "the source hasn't been synced yet"));
  if (src.version_id !== r.verified_on_version) return fail(t("a fost verificată pe o versiune mai veche a sursei", "it was verified against an older version of the source"));
  // Verificarea finală, la fiecare citire: citatul trebuie să existe literal în textul în vigoare.
  if (!quoteIn(hayOf(src.version_id), r.quote)) return fail(t("citatul nu se mai găsește în textul în vigoare", "the quote is no longer in the text in force"));

  const value = json<T | null>(r.value, null);
  if (value === null) return fail(t("nu are valoare completată", "it has no value filled in"));
  return {
    ok: true,
    value,
    from: {
      ruleId: r.id, label: r.label, sourceId: r.source_id, sourceTitle: src.title, sourceRef: r.source_ref,
      officialUrl: src.official_url, quote: r.quote, verifiedBy: r.verified_by, verifiedAt: r.verified_at, versionId: src.version_id,
      appliesTo: json<{ tipuri?: string[] }>(r.applies_when, {}).tipuri ?? [],
    },
  };
}

/**
 * Un om confirmă o regulă. Se acceptă doar dacă citatul există literal în versiunea curentă a sursei: verificarea nu
 * poate fi făcută „din memorie”, nici de un om, nici de AI.
 */
export function verifyRule(id: string, by: string, input: { quote: string; sourceRef?: string; value?: unknown }): { ok: true } | { ok: false; error: string } {
  const db = getDb();
  const r = db.prepare("SELECT * FROM rules WHERE id = ?").get(id) as RuleRow | undefined;
  if (!r) return { ok: false, error: t("regula nu există", "the rule doesn't exist") };
  if (!r.source_id) return { ok: false, error: t("regula nu are sursă", "the rule has no source") };
  const v = db
    .prepare("SELECT id, text FROM legal_source_versions WHERE source_id = ? AND is_current = 1")
    .get(r.source_id) as { id: number; text: string } | undefined;
  if (!v) return { ok: false, error: t("sursa nu a fost sincronizată; rulează întâi sincronizarea", "the source hasn't been synced; run the sync first") };
  if (!containsQuote(v.text, input.quote)) return { ok: false, error: t("citatul nu apare literal în textul oficial curent", "the quote doesn't appear literally in the current official text") };
  if (!by.trim()) return { ok: false, error: t("verificarea are nevoie de numele celui care verifică", "verification needs the name of whoever verifies") };

  db.prepare(
    `UPDATE rules SET status = 'verificat', quote = ?, source_ref = COALESCE(?, source_ref), value = COALESCE(?, value),
       verified_on_version = ?, verified_by = ?, verified_at = datetime('now'), updated_at = datetime('now') WHERE id = ?`,
  ).run(input.quote, input.sourceRef ?? null, input.value === undefined ? null : JSON.stringify(input.value), v.id, by, id);
  db.prepare("INSERT INTO rule_events (rule_id, actor, action, detail) VALUES (?, ?, 'verificat', ?)")
    .run(id, by, `pe versiunea ${v.id}: "${input.quote.slice(0, 160)}"`);
  return { ok: true };
}

export function rejectRule(id: string, by: string, reason: string) {
  const db = getDb();
  db.prepare("UPDATE rules SET status = 'neverificat', quote = NULL, verified_on_version = NULL, updated_at = datetime('now') WHERE id = ?").run(id);
  db.prepare("INSERT INTO rule_events (rule_id, actor, action, detail) VALUES (?, ?, 'respins', ?)").run(id, by, reason);
}

export function listRules(domain?: string): RuleRow[] {
  const db = getDb();
  return (domain
    ? db.prepare("SELECT * FROM rules WHERE domain = ? ORDER BY id").all(domain)
    : db.prepare("SELECT * FROM rules ORDER BY domain, id").all()) as RuleRow[];
}

export function today(): string {
  return new Date().toISOString().slice(0, 10);
}
