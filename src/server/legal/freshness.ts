import { getDb, json } from "../db.ts";
import { fetchConsolidated, getToken, search } from "./portal-legislativ.ts";
import { normalize } from "./text.ts";

// E textul sincronizat chiar cel în vigoare? Forma consolidată a Portalului poate rămâne în urmă (Legea 35/1994 are
// ultima consolidare în 2002). Verificarea, complet automată și fără AI:
//   1. consolidare din ultimele 12 luni → la zi;
//   2. altfel căutăm pe Portal actele care o modifică, completează sau abrogă, intrate în vigoare după consolidare;
//      dacă există vreunul, textul poate fi depășit → regulile din sursă nu se verifică automat;
//   3. deciziile Curții Constituționale de după consolidare: citim dispozitivul („DECIDE: Respinge / Admite ...”).
//      „Respinge” nu schimbă legea; „Admite” sau un dispozitiv neclar blochează verificarea automată.

export type Freshness = { ok: true; detail: string } | { ok: false; detail: string };

const YEAR_MS = 365 * 24 * 3600 * 1000;
const cache = new Map<string, { at: number; result: Freshness }>();

export async function checkFreshness(sourceId: string): Promise<Freshness> {
  const hit = cache.get(sourceId);
  if (hit && Date.now() - hit.at < 6 * 3600 * 1000) return hit.result;
  const result = await compute(sourceId);
  cache.set(sourceId, { at: Date.now(), result });
  return result;
}

async function compute(sourceId: string): Promise<Freshness> {
  const db = getDb();
  const s = db.prepare(
    `SELECT s.adapter, s.locator, v.in_force_from FROM legal_sources s
     JOIN legal_source_versions v ON v.source_id = s.id AND v.is_current = 1 WHERE s.id = ?`,
  ).get(sourceId) as { adapter: string; locator: string; in_force_from: string | null } | undefined;
  if (!s) return { ok: false, detail: "sursa nu e sincronizată" };
  if (s.adapter !== "portal_legislativ") return { ok: false, detail: "sursă din afara Portalului Legislativ: prospețimea nu se poate verifica automat" };
  if (!s.in_force_from) return { ok: false, detail: "nu știm data consolidării" };
  if (Date.now() - new Date(s.in_force_from).getTime() < YEAR_MS) return { ok: true, detail: `consolidată pe ${s.in_force_from}` };

  const loc = json<{ numar?: number; an?: number }>(s.locator, {});
  if (!loc.numar || !loc.an) return { ok: false, detail: "lipsește numărul actului pentru căutarea modificărilor" };
  const ref = new RegExp(`\\bnr\\.\\s*${loc.numar}\\s*/\\s*${loc.an}\\b`);

  try {
    const token = await getToken();
    const found = [];
    for (const q of [{ titlu: `nr. ${loc.numar}/${loc.an}` }, { text: `nr. ${loc.numar}/${loc.an}` }]) {
      for (let page = 0; page < 5; page++) {
        const r = await search(q, page, token);
        found.push(...r);
        if (r.length < 10) break;
      }
    }
    const after = [...new Map(found.map((a) => [a.linkHtml, a])).values()]
      .filter((a) => a.dataVigoare > s.in_force_from! && ref.test(normalize(a.titlu)));
    const amending = after.filter((a) => /modific|complet|abrog|suspend/i.test(a.titlu) && !/^DECIZI/i.test(a.tipAct));
    if (amending.length) {
      return { ok: false, detail: `acte care o modifică după consolidarea din ${s.in_force_from}: ${amending.map(label).join("; ")}` };
    }
    const ccr = after.filter((a) => /^DECIZI/i.test(a.tipAct) && /neconstitu/i.test(a.titlu));
    for (const d of ccr) {
      const outcome = await ccrOutcome(d.linkHtml);
      if (outcome !== "respinge") {
        return { ok: false, detail: `decizia CCR ${label(d)} ${outcome === "admite" ? "admite o excepție de neconstituționalitate" : "are un dispozitiv pe care nu l-am putut citi"}` };
      }
    }
    return {
      ok: true,
      detail: `ultima consolidare ${s.in_force_from}; niciun act modificator după ea${ccr.length ? `; deciziile CCR de după (${ccr.map(label).join(", ")}) resping excepțiile` : ""}`,
    };
  } catch (e) {
    return { ok: false, detail: `nu am putut verifica modificările pe Portal: ${e instanceof Error ? e.message : String(e)}` };
  }
}

const label = (a: { tipAct: string; numar: string; dataVigoare: string }) => `${a.tipAct.toLowerCase()} nr. ${a.numar} (în vigoare ${a.dataVigoare})`;

/** Dispozitivul unei decizii CCR: primul verb după „DECIDE:”. */
export async function ccrOutcome(link: string): Promise<"respinge" | "admite" | "necunoscut"> {
  const page = await fetchConsolidated(link).catch(() => null);
  return page ? ccrOutcomeFromText(page.text) : "necunoscut";
}

export function ccrOutcomeFromText(text: string): "respinge" | "admite" | "necunoscut" {
  const m = normalize(text).match(/DECIDE\s*:\s*([\s\S]{0,200})/i);
  if (!m) return "necunoscut";
  const head = m[1].replace(/\s+/g, " ").trim();
  if (/^(Respinge|Constată că .{0,80}respinge)/i.test(head)) return "respinge";
  if (/^Admite/i.test(head)) return "admite";
  return "necunoscut";
}
