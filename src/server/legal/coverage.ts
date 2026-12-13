import { readFileSync } from "node:fs";
import { jurisdictionSql } from "./jurisdiction-scope.ts";
import path from "node:path";
import { getDb, json } from "../db.ts";
import { kvGet, kvSet } from "../kv.ts";
import { declarationRules, deadlineRuleFor, resolveRule } from "./rules.ts";
import { recordChange } from "./changes.ts";
import { obligations } from "../filings/plan.ts";
import { institutions } from "../contacts.ts";
import { t } from "../../i18n.ts";

// Harta acoperirii: tot ce îi dăm organizatorului (o sumă, un termen, un aviz, o depunere, o adresă) trebuie să se
// sprijine pe o sursă oficială, adusă la zi, și pe o regulă verificată. Aici se verifică, în cod, la fiecare ciclu:
// orice element fără sursă sigură e un gol, apare în /surse (doar echipa) și o singură dată în jurnal.

export type CoverageItem = {
  key: string;                                   // stabil, pentru jurnal (un gol nou se anunță o singură dată)
  area: "surse" | "declaratii" | "termene" | "avize" | "depuneri" | "institutii";
  label: string;
  ok: boolean;
  detail: string;
};
export type Coverage = { at: string; items: CoverageItem[]; gaps: number };

const MAX_SYNC_AGE_H = 48;                       // o sursă neverificată pe Portal de peste 2 zile nu mai e „la zi”

const ruleState = (id: string) => {
  const r = getDb().prepare("SELECT id, status, label, verification FROM rules WHERE id = ?").get(id) as
    { id: string; status: string; label: string; verification: string | null } | undefined;
  if (!r) return { ok: false, detail: t(`regula ${id} nu există în registru`, `rule ${id} isn't in the registry`) };
  const res = resolveRule(id);
  if (res.ok) return { ok: true, detail: `${t("verificată pe", "verified on")} ${res.from.sourceTitle ?? t("sursă", "source")}${res.from.sourceRef ? `, ${res.from.sourceRef}` : ""}` };
  const motiv = json<{ motiv?: string }>(r.verification, {}).motiv;
  return { ok: false, detail: t(`regula ${id} e „${r.status}”`, `rule ${id} is “${r.status}”`) + (motiv ? `: ${motiv}` : "") };
};

export function computeCoverage(): Coverage {
  const db = getDb();
  const items: CoverageItem[] = [];
  const add = (i: CoverageItem) => items.push(i);

  // 1. Sursele: aduse cu succes recent, fără erori la ultima sincronizare.
  const sources = db.prepare(
    `SELECT s.id, s.title, s.adapter,
       (SELECT fetched_at FROM legal_source_versions WHERE source_id = s.id AND is_current = 1) AS fetched,
       (SELECT MAX(started_at) FROM legal_sync_runs WHERE source_id = s.id AND outcome != 'eroare') AS last_ok,
       (SELECT outcome || ': ' || COALESCE(detail,'') FROM legal_sync_runs WHERE source_id = s.id ORDER BY id DESC LIMIT 1) AS last
     FROM legal_sources s WHERE ${jurisdictionSql("s.jurisdiction")} ORDER BY s.id`,
  ).all() as { id: string; title: string; adapter: string; fetched: string | null; last_ok: string | null; last: string | null }[];
  for (const s of sources) {
    const ageH = s.last_ok ? (Date.now() - new Date(`${s.last_ok.replace(" ", "T")}Z`).getTime()) / 3600_000 : Infinity;
    const ok = Boolean(s.fetched) && (s.adapter === "manual" || ageH <= MAX_SYNC_AGE_H);
    add({
      key: `sursa:${s.id}`, area: "surse", label: s.title, ok,
      detail: !s.fetched ? t("textul oficial nu a fost adus încă", "the official text hasn't been fetched yet") : ok ? t(`verificată pe sursa oficială acum ${Math.round(ageH)} h`, `checked against the official source ${Math.round(ageH)} h ago`)
        : t(`nu a mai putut fi verificată de ${Number.isFinite(ageH) ? `${Math.round(ageH)} h` : "la adăugare"} (${s.last ?? "fără rulări"})`, `couldn't be checked for ${Number.isFinite(ageH) ? `${Math.round(ageH)} h` : "since it was added"} (${s.last ?? "no runs"})`),
    });
  }

  // 2. Declarațiile și taxele: suma (cota) și termenul fiecăreia, din reguli verificate.
  const decls = new Map<string, string>();
  for (const d of declarationRules()) if (!decls.has(d.declId)) decls.set(d.declId, d.label);
  // TVA nu e o declarație HubStage (o face contabilul, din situația noastră), dar cota și termenul ei trebuie acoperite.
  for (const r of db.prepare("SELECT id, label, presentation FROM rules WHERE kind IN ('cota','suma_fixa') AND json_extract(presentation, '$.declaratie') = 'tva'").all() as { id: string; label: string }[]) {
    decls.set("tva", "TVA");
    const st = ruleState(r.id);
    add({ key: `declaratie:${r.id}`, area: "declaratii", label: `${r.label}`, ok: st.ok, detail: st.detail });
  }
  for (const d of declarationRules()) {
    const st = ruleState(d.ruleId);
    add({ key: `declaratie:${d.ruleId}`, area: "declaratii", label: `${d.label}: ${t("cota / suma", "rate / amount")}`, ok: st.ok, detail: st.detail });
  }
  for (const [declId, label] of decls) {
    const dl = deadlineRuleFor(declId);
    const st = dl ? ruleState(dl) : { ok: false, detail: t("nicio regulă de termen nu acoperă această declarație", "no deadline rule covers this declaration") };
    add({ key: `termen:${declId}`, area: "termene", label: `${label}: ${t("termenul", "deadline")}`, ok: st.ok, detail: st.detail });
  }

  // 3. Avizele: regula care spune când e obligatoriu fiecare.
  for (const p of db.prepare("SELECT id, name, rule_id FROM permit_types ORDER BY id").all() as { id: string; name: string; rule_id: string | null }[]) {
    const st = p.rule_id ? ruleState(p.rule_id) : { ok: false, detail: t("avizul nu are regulă asociată", "the permit has no rule attached") };
    add({ key: `aviz:${p.id}`, area: "avize", label: p.name, ok: st.ok, detail: st.detail });
  }

  // 4. Depunerile: termenul, declarația din care vin sumele și instituția (cu adresă verificată) pentru fiecare.
  const insts = institutions();
  const contacts = new Map((db.prepare("SELECT institution_id, status, detail FROM institution_contacts").all() as
    { institution_id: string; status: string; detail: string }[]).map((c) => [c.institution_id, c]));
  for (const o of obligations()) {
    const problems: string[] = [];
    if (o.termen_regula && !ruleState(o.termen_regula).ok) problems.push(ruleState(o.termen_regula).detail);
    for (const d of [o.declaratie].flat().filter(Boolean) as string[]) if (!decls.has(d)) problems.push(t(`declarația ${d} nu are regulă de calcul`, `declaration ${d} has no calculation rule`));
    add({ key: `depunere:${o.id}`, area: "depuneri", label: o.nume, ok: !problems.length, detail: problems.join("; ") || t("termen și sume din reguli verificate", "deadline and amounts from verified rules") });
  }

  // 5. Instituțiile: pentru fiecare tip la care depunem, acoperirea pe județe / localități și adresele verificate.
  const localitati = JSON.parse(readFileSync(path.resolve("data/institutii/localitati.json"), "utf8")).localitati as Record<string, string>;
  const counties = [...new Set(Object.values(localitati))];
  for (const tip of [...new Set(obligations().map((o) => o.institutie).filter(Boolean) as string[])]) {
    const ofTip = insts.filter((i) => i.tip === tip);
    const verified = ofTip.filter((i) => contacts.get(i.id)?.status === "verificat");
    // Localitățile pentru care nu avem deloc instituția competentă (ex. direcția de taxe locale în afara Bucureștiului).
    // București: instituția se alege după sector (Depuneri cere sectorul), deci e acoperit dacă avem toate cele 6 sectoare.
    const covers = (i: (typeof ofTip)[number], loc: string, county: string) => (i.judete.includes("*") || i.judete.includes(county)) &&
      (!i.localitati || i.localitati.includes(loc) || (loc === "București" && [1, 2, 3, 4, 5, 6].every((s) => ofTip.some((j) => j.localitati?.includes(`București Sector ${s}`)))));
    const uncovered = Object.entries(localitati).filter(([loc, county]) => !ofTip.some((i) => covers(i, loc, county))).map(([loc]) => loc);
    add({
      key: `institutii:${tip}:acoperire`, area: "institutii", label: `${tip.toUpperCase()}: ${t("instituția competentă pentru fiecare localitate", "the competent institution for every locality")}`, ok: !uncovered.length,
      detail: uncovered.length ? t(`lipsește pentru ${uncovered.length} din ${Object.keys(localitati).length} localități`, `missing for ${uncovered.length} of ${Object.keys(localitati).length} localities`) + `: ${uncovered.slice(0, 8).join(", ")}${uncovered.length > 8 ? "…" : ""}` : t(`toate cele ${counties.length} județe acoperite`, `all ${counties.length} counties covered`),
    });
    add({
      key: `institutii:${tip}:adrese`, area: "institutii", label: `${tip.toUpperCase()}: ${t("adresa de depunere verificată pe pagina oficială", "filing address verified on the official page")}`, ok: verified.length === ofTip.length,
      detail: `${t(`${verified.length} din ${ofTip.length} verificate`, `${verified.length} of ${ofTip.length} verified`)}${verified.length < ofTip.length ? `; ${t("lipsesc", "missing")}: ${ofTip.filter((i) => !verified.includes(i)).slice(0, 6).map((i) => `${i.nume} (${contacts.get(i.id)?.detail?.slice(0, 80) ?? t("neverificată încă", "not verified yet")})`).join("; ")}` : ""}`,
    });
  }

  return { at: new Date().toISOString(), items, gaps: items.filter((i) => !i.ok).length };
}

/** Pasul din ciclu: calculează harta, o păstrează și anunță în jurnal doar golurile noi (și pe cele închise). */
export function checkCoverage(): Coverage {
  const cov = computeCoverage();
  const before = new Set(lastCoverage()?.items.filter((i) => !i.ok).map((i) => i.key) ?? []);
  for (const i of cov.items) {
    if (!i.ok && !before.has(i.key)) recordChange("gol_acoperire", `Gol: ${i.label}. ${i.detail}`, { detail: { key: i.key } });
    if (i.ok && before.has(i.key)) recordChange("gol_inchis", `Acoperit: ${i.label}. ${i.detail}`, { detail: { key: i.key } });
  }
  kvSet("legal.coverage", JSON.stringify(cov));
  return cov;
}

export const lastCoverage = (): Coverage | null => json<Coverage | null>(kvGet("legal.coverage"), null);
