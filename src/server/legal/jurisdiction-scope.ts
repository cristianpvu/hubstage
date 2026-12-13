import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { kvGet, kvSet } from "../kv.ts";
import { t } from "../../i18n.ts";

// Pachetele de jurisdicție (data/legal/jurisdictii/<cc>.json) și ce jurisdicții urmărește ciclul juridic.
// România mereu; un pachet străin intră în sincronizare și verificare doar după ce cineva are nevoie de el
// („Pregătește acum” pe un eveniment din acea țară), ca ciclul să nu consume citiri AI pe țări în care nimeni
// nu organizează nimic. Modul fără dependențe de sync/rules, ca să-l poată folosi oricine fără importuri circulare.

export type PackSource = {
  id: string; title: string; kind: string; issuer?: string; adapter: string; locator: Record<string, unknown>;
  official_url?: string | null; topics?: string[]; check_every_h?: number;
};
export type PackObligation = {
  id: string; tip: "tva" | "taxa_locala" | "drepturi_autor" | "artisti_straini" | "raportare" | "moneda";
  label: string; kind: string; source_id?: string; autoritate?: string; note?: string;
};
export type Pack = {
  tara: string; nume: string; moneda?: string; ue?: boolean; curs?: { banca: string; url: string };
  surse: PackSource[]; obligatii: PackObligation[];
};

const DIR = () => path.resolve("data/legal/jurisdictii");
const CODE = /^[A-Z]{2}$/;
let cache: Map<string, Pack> | null = null;

/** Toate pachetele, după cod (RO, EU, HU …). Citite o dată pe proces. */
export function packs(): Map<string, Pack> {
  if (cache) return cache;
  const out = new Map<string, Pack>();
  if (existsSync(DIR())) {
    for (const f of readdirSync(DIR()).filter((x) => x.endsWith(".json")).sort()) {
      const p = JSON.parse(readFileSync(path.join(DIR(), f), "utf8")) as Pack;
      out.set(p.tara, p);
    }
  }
  cache = out;
  return out;
}

export const packFor = (cc: string): Pack | undefined => packs().get(cc.toUpperCase());
export const isEu = (cc: string) => packFor(cc)?.ue === true;

const KEY = "legal.jurisdictii";

export function activeJurisdictions(): string[] {
  try {
    const v = JSON.parse(kvGet(KEY) ?? "[]") as unknown;
    return Array.isArray(v) ? v.filter((c): c is string => typeof c === "string" && CODE.test(c)) : [];
  } catch {
    return [];
  }
}

export function activateJurisdiction(cc: string) {
  if (!CODE.test(cc) || !packFor(cc)) throw new Error(t("nu avem încă un pachet pentru această țară", "we don't cover this country yet"));
  const cur = new Set(activeJurisdictions());
  cur.add(cc);
  kvSet(KEY, JSON.stringify([...cur].sort()));
}

/** Jurisdicțiile din ciclu: RO, cele activate și UE dacă vreuna dintre ele (sau România) e stat membru. */
export function scopedJurisdictions(): string[] {
  const act = activeJurisdictions();
  return [...new Set(["RO", ...act, ...(act.some(isEu) ? ["EU"] : [])])];
}

/** Condiția SQL pentru coloana `col` (ex. "s.jurisdiction"). Codurile sunt validate, deci pot sta direct în text. */
export function jurisdictionSql(col: string, codes: string[] = scopedJurisdictions()): string {
  const safe = codes.filter((c) => CODE.test(c));
  return `${col} IN (${safe.map((c) => `'${c}'`).join(",") || "'RO'"})`;
}
