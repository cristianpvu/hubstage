import { getDb, json } from "../db.ts";
import { fetchConsolidated, getToken, search, type PortalAct } from "./portal-legislativ.ts";
import { normalize } from "./text.ts";

// E textul sincronizat chiar cel în vigoare? Forma consolidată a Portalului rămâne în urmă după fiecare act
// modificator (zile sau luni; Legea 35/1994 are ultima consolidare în 2002). La fiecare sincronizare, pentru fiecare
// sursă, căutăm pe Portal, fără AI:
//   1. actele care o modifică / completează / abrogă / suspendă, în vigoare DUPĂ ultima consolidare: textul nostru nu
//      le conține încă. Din textul lor scoatem articolele atinse („La articolul 20, alineatul (1) se modifică”), ca să
//      scoatem din calcule doar regulile de pe acele articole (sau toate, dacă nu putem stabili articolele);
//   2. actele publicate dar care intră în vigoare în viitor: le semnalăm, regula rămâne valabilă până la acea dată;
//   3. deciziile CCR de după consolidare: citim dispozitivul („DECIDE: Respinge / Admite”). Admite sau neclar = blocaj.
//
// Limită cunoscută: un act „omnibus” care modifică legea fără s-o numească în titlu nu e prins aici; îl prinde
// descoperirea (discover.ts), care caută pe cuvinte-cheie și semnalează actele care par să modifice o sursă.

export type LaterAct = { act: PortalAct; inForce: boolean; articles: number[] | null };
export type Freshness =
  | { ok: true; detail: string; upcoming: LaterAct[] }
  | { ok: false; detail: string; pending: LaterAct[]; ccrBlocking: PortalAct[] };

const cache = new Map<string, { at: number; result: Freshness }>();
const today = () => new Date().toISOString().slice(0, 10);
export const actLabel = (a: Pick<PortalAct, "tipAct" | "numar" | "dataVigoare">) =>
  `${a.tipAct.toLowerCase()} nr. ${a.numar} (în vigoare ${a.dataVigoare})`;

export async function checkFreshness(sourceId: string, opts: { noCache?: boolean } = {}): Promise<Freshness> {
  const hit = cache.get(sourceId);
  if (!opts.noCache && hit && Date.now() - hit.at < 3 * 3600 * 1000) return hit.result;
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
  const fail = (detail: string): Freshness => ({ ok: false, detail, pending: [], ccrBlocking: [] });
  if (!s) return fail("sursa nu e sincronizată");
  if (s.adapter === "http") {
    // Pagini oficiale din afara Portalului (EUR-Lex, gov.uk, autorități fiscale străine): emitentul le ține la zi, iar
    // noi le aducem direct. Le socotim la zi doar dacă ultima sincronizare reușită e din ultimele 7 zile.
    const run = db.prepare(
      `SELECT started_at FROM legal_sync_runs WHERE source_id = ? AND outcome IN ('nou', 'schimbat', 'neschimbat') ORDER BY id DESC LIMIT 1`,
    ).get(sourceId) as { started_at: string } | undefined;
    if (!run || Date.now() - Date.parse(`${run.started_at.replace(" ", "T")}Z`) > 7 * 86400000) return fail("pagina oficială nu a mai fost adusă de peste 7 zile");
    return { ok: true, detail: `pagina oficială a emitentului, adusă la ${run.started_at.slice(0, 10)}`, upcoming: [] };
  }
  if (s.adapter !== "portal_legislativ" && s.adapter !== "portal_link") return fail("sursă din afara Portalului Legislativ: prospețimea nu se poate verifica automat");
  if (!s.in_force_from) return fail("nu știm data consolidării");
  const loc = json<{ numar?: number; an?: number; titlu_referinta?: string }>(s.locator, {});
  if ((!loc.numar || !loc.an) && !loc.titlu_referinta) return fail("lipsește numărul actului pentru căutarea modificărilor");

  let later: PortalAct[];
  try {
    later = loc.numar && loc.an ? await actsReferencing(loc.numar, loc.an, s.in_force_from) : await actsReferencingTitle(loc.titlu_referinta!, s.in_force_from);
  } catch (e) {
    return fail(`nu am putut verifica modificările pe Portal: ${e instanceof Error ? e.message : String(e)}`);
  }

  // Decretele de promulgare doar promulgă legea modificatoare (care apare separat); deciziile CCR se tratează mai jos.
  const modifying = later.filter((a) => /modific|complet|abrog|suspend|prorog/i.test(a.titlu) && !/^(DECIZI|DECRET)/i.test(a.tipAct));
  const withArticles: LaterAct[] = [];
  for (const a of modifying) {
    withArticles.push({ act: a, inForce: a.dataVigoare <= today(), articles: loc.numar && loc.an ? await touchedArticles(a, loc.numar, loc.an) : null });
  }
  const pending = withArticles.filter((l) => l.inForce);
  const upcoming = withArticles.filter((l) => !l.inForce);

  const ccrBlocking: PortalAct[] = [];
  const ccr = later.filter((a) => /^DECIZI/i.test(a.tipAct) && /neconstitu/i.test(a.titlu));
  for (const d of ccr) if ((await ccrOutcome(d.linkHtml)) !== "respinge") ccrBlocking.push(d);

  if (pending.length || ccrBlocking.length) {
    const parts = [
      ...pending.map((p) => `${actLabel(p.act)}${p.articles?.length ? ` (art. ${p.articles.join(", ")})` : ""}`),
      ...ccrBlocking.map((d) => `decizia CCR ${actLabel(d)}, care nu respinge excepția`),
    ];
    return { ok: false, detail: `modificări după consolidarea din ${s.in_force_from}, încă neintegrate în textul oficial: ${parts.join("; ")}`, pending, ccrBlocking };
  }
  return {
    ok: true,
    upcoming,
    detail: `consolidată pe ${s.in_force_from}; niciun act modificator în vigoare după ea${ccr.length ? `; deciziile CCR de după resping excepțiile` : ""}${upcoming.length ? `; modificări viitoare: ${upcoming.map((u) => actLabel(u.act)).join(", ")}` : ""}`,
  };
}

/** Actele de pe Portal care numesc „nr. N/AN” în titlu, intrate (sau care intră) în vigoare după `since`. */
/** Pentru acte fără număr (norme, metodologii): actele care le modifică, după un fragment din titlul lor. */
async function actsReferencingTitle(fragment: string, since: string): Promise<PortalAct[]> {
  const token = await getToken();
  const found: PortalAct[] = [];
  for (let page = 0; page < 5; page++) {
    const r = await search({ titlu: fragment }, page, token);
    found.push(...r);
    if (r.length < 10) break;
  }
  const frag = normalize(fragment).toLowerCase();
  return [...new Map(found.map((a) => [a.linkHtml, a])).values()]
    .filter((a) => a.dataVigoare > since && normalize(a.titlu).toLowerCase().includes(frag));
}

async function actsReferencing(numar: number, an: number, since: string): Promise<PortalAct[]> {
  const ref = new RegExp(`\\bnr\\.\\s*${numar}\\s*/\\s*${an}\\b`);
  const token = await getToken();
  const found: PortalAct[] = [];
  // Căutăm pe ani, de la anul consolidării până la anul următor (actele publicate acum pot intra în vigoare la anul):
  // fără filtrul de an, pentru legi citate des (Codul fiscal) primele pagini ar fi pline de acte vechi.
  const years: number[] = [];
  for (let y = Number(since.slice(0, 4)); y <= new Date().getFullYear() + 1; y++) years.push(y);
  for (const y of years) {
    for (let page = 0; page < 5; page++) {
      const r = await search({ titlu: `nr. ${numar}/${an}`, an: y }, page, token);
      found.push(...r);
      if (r.length < 10) break;
    }
  }
  return [...new Map(found.map((a) => [a.linkHtml, a])).values()]
    .filter((a) => a.dataVigoare > since && ref.test(normalize(a.titlu)));
}

/**
 * Articolele sursei atinse de un act modificator, din textul lui („La articolul 20, alineatul (1) se modifică ...”,
 * „Articolul 481 se abrogă”). Null dacă nu putem citi actul sau nu găsim nicio mențiune clară.
 */
export async function touchedArticles(act: PortalAct, numar: number, an: number): Promise<number[] | null> {
  // Titlul e cel mai precis când numește articolele („pentru modificarea art. 8 alin. (5) din Legea nr. 227/2015”).
  const fromTitle = articlesInTitle(act.titlu);
  if (fromTitle) return fromTitle;
  const page = await fetchConsolidated(act.linkHtml).catch(() => null);
  return page ? articlesFromText(page.text, numar, an) : null;
}

export function articlesInTitle(titlu: string): number[] | null {
  const t = normalize(titlu).replace(/\s+/g, " ");
  const m = t.match(/(?:modificarea|completarea|abrogarea)\s+(?:și\s+(?:completarea|modificarea)\s+)?((?:(?:art\.|articolului|articolelor)\s*[\d^,\s și-]+(?:alin\.\s*\(\d+\)\s*)?)+)\s*(?:din|al|ale)/i);
  if (!m) return null;
  const nums = [...m[1].matchAll(/(\d+)(?:\^\d+)?/g)].map((x) => Number(x[1]));
  // ignorăm numerele de alineat (cele din paranteze au fost incluse; le scoatem)
  const alin = new Set([...m[1].matchAll(/\((\d+)\)/g)].map((x) => Number(x[1])));
  const arts = nums.filter((n, i) => !alin.has(n) || nums.indexOf(n) !== i);
  return arts.length ? [...new Set(arts)].sort((a, b) => a - b) : null;
}

export function articlesFromText(text: string, numar: number, an: number): number[] | null {
  const t = normalize(text);
  // Restrângem la pasajele care privesc sursa: după „Legea nr. N/AN” până la următoarea mențiune a altei legi.
  const refRe = new RegExp(`(?:Legea|Legii|Codul|Codului)[^.]{0,80}?nr\\.\\s*${numar}\\s*/\\s*${an}`, "gi");
  const starts = [...t.matchAll(refRe)].map((m) => m.index!);
  const scope = starts.length ? starts.map((i) => t.slice(i, i + 20000)).join("\n") : t;
  const nums = new Set<number>();
  for (const m of scope.matchAll(/\b(?:La\s+)?articolul\s+(\d+)(?:\^\d+)?\b/gi)) nums.add(Number(m[1]));
  for (const m of scope.matchAll(/\bart\.\s*(\d+)(?:\^\d+)?\b/gi)) nums.add(Number(m[1]));
  return nums.size ? [...nums].sort((a, b) => a - b) : null;
}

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

/** Articolul principal al unei reguli („art. 20 alin. (1)” → 20). */
export function ruleArticle(sourceRef: string | null): number | null {
  const m = sourceRef?.match(/art\.\s*(\d+)/i);
  return m ? Number(m[1]) : null;
}
