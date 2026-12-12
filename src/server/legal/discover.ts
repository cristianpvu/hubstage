import { readFileSync } from "node:fs";
import path from "node:path";
import { z } from "zod";
import { getDb, tx } from "../db.ts";
import { aiAvailable, structured } from "../ai.ts";
import { fetchConsolidated, getToken, search, type PortalAct } from "./portal-legislativ.ts";
import { syncSource } from "./sync.ts";
import { recordChange } from "./changes.ts";
import { articlesFromText, ruleArticle } from "./freshness.ts";

// Descoperirea: găsește singură actele noi care contează pentru organizatori (o taxă nouă, un timbru modificat, o
// metodologie ORDA, o regulă de avizare) și le aduce în sistem, fără intervenție:
//
//   1. căutări pe Portal Legislativ din data/legal/watch.json, pe anul curent și pe cel precedent;
//   2. fiecare act nou, încă neevaluat, e citit (titlu + începutul textului) și clasificat de AI;
//   3. codul validează clasificarea (categorii și forme permise, id-uri noi, maximum 5 reguli pe act);
//   4. un act relevant devine sursă (sincronizată imediat); regulile propuse intră „neverificat” și trec prin
//      verificarea automată ca oricare alta: nicio cifră nu ajunge în calcule doar pentru că a găsit-o descoperirea;
//   5. un act care pare să modifice o sursă existentă (ex. o ordonanță „omnibus”) scoate din calcule regulile de pe
//      articolele atinse, până la consolidarea oficială.
// Fiecare act evaluat rămâne în discovered_acts, cu decizia și motivul, ca să nu fie reevaluat la nesfârșit.

const CATEGORIES = ["taxa_bilete", "timbru", "drepturi_autor", "impozit_local", "tva", "avize", "consumator", "altul"] as const;
const KINDS = ["cota", "suma_fixa", "termen", "cerinta", "prag"] as const;
const DOMAINS = ["declaratii", "avize", "fiscalizare", "consumator"] as const;

const Classification = z.object({
  relevant: z.boolean().describe("true doar dacă actul stabilește sau schimbă obligații pentru organizatorii de evenimente cu bilete (taxe, timbre, drepturi de autor, impozite, TVA, avize, reguli pentru bilete)"),
  categorie: z.enum(CATEGORIES),
  motiv: z.string().describe("o propoziție: de ce e sau nu e relevant"),
  modifica_sursa: z.string().describe("id-ul sursei existente pe care actul o modifică, din lista dată; gol dacă niciuna"),
  autoritate: z.string().describe("cui se plătește / depune, dacă e cazul; gol altfel"),
  reguli: z.array(z.object({
    id: z.string().describe('identificator nou, litere mici, cu puncte: ex. "timbru.cultural.cota"'),
    label: z.string().describe("numele obligației, scurt"),
    kind: z.enum(KINDS),
    domain: z.enum(DOMAINS),
    note: z.string().describe("ce stabilește actul despre ea, cu articolul, fără să inventezi cifre"),
  })).describe("obligațiile concrete pe care le stabilește actul; listă goală dacă nu e relevant sau doar modifică o regulă existentă"),
});
type Classification = z.infer<typeof Classification>;

const SYSTEM =
  "Ești jurist specializat în obligațiile organizatorilor de evenimente din România (taxe și timbre pe bilete, drepturi de " +
  "autor, impozit pe spectacole, TVA, avize ISU / primărie / pază, reguli pentru vânzarea biletelor). Primești titlul și " +
  "începutul unui act normativ. Spui dacă îi privește pe organizatori și ce obligații concrete stabilește. Nu inventa cifre; " +
  "nu considera relevante actele care doar citează în trecere o lege (ex. bugete, numiri, alte domenii).";

export type DiscoverResult = { searched: number; evaluated: number; relevant: number; registered: string[]; rules: string[]; errors: string[] };

type Watch = { queries: { text?: string; titlu?: string; tema: string }[] };

const slug = (s: string) => s.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

/** Validarea în cod a clasificării: ce trece de aici poate intra în sistem (tot neverificat). */
export function validateClassification(c: Classification, existingRuleIds: Set<string>, sourceIds: Set<string>): { ok: Classification; dropped: string[] } {
  const dropped: string[] = [];
  const reguli = c.reguli.filter((r) => {
    if (!/^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(r.id)) return dropped.push(`${r.id}: id invalid`), false;
    if (existingRuleIds.has(r.id)) return dropped.push(`${r.id}: există deja`), false;
    return true;
  }).slice(0, 5);
  const modifica_sursa = sourceIds.has(c.modifica_sursa) ? c.modifica_sursa : "";
  const relevant = c.relevant && c.categorie !== "altul";
  return { ok: { ...c, relevant, reguli: relevant ? reguli : [], modifica_sursa: relevant ? modifica_sursa : "" }, dropped };
}

export async function discover(opts: { maxActs?: number } = {}): Promise<DiscoverResult> {
  const res: DiscoverResult = { searched: 0, evaluated: 0, relevant: 0, registered: [], rules: [], errors: [] };
  if (!aiAvailable()) return { ...res, errors: ["AI oprit"] };
  const db = getDb();
  const watch = JSON.parse(readFileSync(path.resolve("data/legal/watch.json"), "utf8")) as Watch;
  // Fereastră fixă (anul trecut + anul curent); actele deja evaluate sunt sărite după discovered_acts. Fără fereastră
  // mobilă: o rulare cu erori n-are voie să piardă acte.
  const since = `${new Date().getFullYear() - 1}-01-01`;
  const known = new Set((db.prepare("SELECT link FROM discovered_acts").all() as { link: string }[]).map((r) => r.link));
  const sources = db.prepare("SELECT id, locator FROM legal_sources").all() as { id: string; locator: string }[];
  const sourceKey = new Set(sources.map((s) => { const l = JSON.parse(s.locator); return `${l.tip}-${l.numar}-${l.an}`; }));

  // 1. Căutări
  const token = await getToken();
  const found = new Map<string, PortalAct & { query: string }>();
  const year = new Date().getFullYear();
  for (const q of watch.queries) {
    for (const an of [year, year - 1]) {
      try {
        const acts = await search({ text: q.text, titlu: q.titlu, an }, 0, token);
        res.searched++;
        for (const a of acts) if (a.dataVigoare >= since && !known.has(a.linkHtml)) found.set(a.linkHtml, { ...a, query: q.text ?? q.titlu ?? "" });
      } catch (e) {
        res.errors.push(`căutarea „${q.text ?? q.titlu}”: ${e instanceof Error ? e.message : String(e)}`);
      }
    }
  }
  const candidates = [...found.values()]
    .filter((a) => !sourceKey.has(`${tipOf(a)}-${a.numar}-${yearOf(a)}`))
    .sort((a, b) => b.dataVigoare.localeCompare(a.dataVigoare))
    .slice(0, opts.maxActs ?? 15);

  // 2–5. Evaluare
  const ruleIds = new Set((db.prepare("SELECT id FROM rules").all() as { id: string }[]).map((r) => r.id));
  const sourceIds = new Set(sources.map((s) => s.id));
  for (const a of candidates) {
    res.evaluated++;
    const remember = (status: string, reason: string, sourceId?: string) =>
      db.prepare(`INSERT OR REPLACE INTO discovered_acts (link, tip, numar, an, titlu, data_vigoare, query, status, reason, source_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
        .run(a.linkHtml, a.tipAct, a.numar, yearOf(a), a.titlu.replace(/\s+/g, " ").slice(0, 400), a.dataVigoare, a.query, status, reason, sourceId ?? null);
    try {
      const page = await fetchConsolidated(a.linkHtml).catch(() => null);
      const text = page?.text ?? a.text;
      const raw = await structured(SYSTEM, [{ title: a.titlu.replace(/\s+/g, " ").slice(0, 200), text: text.slice(0, 12000) }],
        `Surse deja în sistem (id: titlu): ${sources.map((s) => s.id).join(", ")}.\nClasifică actul.`, Classification);
      if (!raw) { remember("eroare", "clasificare fără structura cerută"); continue; }
      const { ok: c, dropped } = validateClassification(raw, ruleIds, sourceIds);
      if (!c.relevant) { remember("irelevant", c.motiv); continue; }
      res.relevant++;

      // Un act care modifică o sursă existentă: regulile de pe articolele atinse ies din calcule până la consolidare.
      if (c.modifica_sursa) markModified(c.modifica_sursa, a, text);

      // Actul devine sursă, sincronizată imediat.
      const sourceId = `${slug(tipOf(a))}-${a.numar}-${yearOf(a)}`;
      tx((db) => {
        db.prepare(`INSERT OR IGNORE INTO legal_sources (id, title, kind, issuer, adapter, locator, official_url, topics, check_every_h, origin)
                    VALUES (?, ?, ?, ?, 'portal_link', ?, ?, ?, 24, ?)`)
          .run(sourceId, a.titlu.replace(/\s+/g, " ").replace(/\s*EMITENT.*$/i, "").slice(0, 300), slug(tipOf(a)), a.emitent || null,
            JSON.stringify({ url: a.linkHtml, tip: tipOf(a), numar: Number(a.numar) || null, an: yearOf(a) }), a.linkHtml, JSON.stringify([c.categorie]),
            JSON.stringify({ descoperit: new Date().toISOString(), cautare: a.query, motiv: c.motiv }));
        for (const r of c.reguli) {
          const pres = r.domain === "declaratii" && (r.kind === "cota" || r.kind === "suma_fixa")
            ? JSON.stringify({ declaratie: slug(r.id.split(".").slice(0, 2).join("-")), autoritate: c.autoritate || undefined, ordine: 70 }) : null;
          db.prepare(`INSERT OR IGNORE INTO rules (id, domain, label, kind, value, source_id, note, presentation) VALUES (?, ?, ?, ?, NULL, ?, ?, ?)`)
            .run(r.id, r.domain, r.label, r.kind, sourceId, r.note, pres);
          ruleIds.add(r.id);
          res.rules.push(r.id);
          recordChange("regula_noua", `Regulă nouă găsită automat: „${r.label}” (${sourceId}). Intră în calcule doar după verificarea automată.`, { sourceId, ruleId: r.id, detail: r });
        }
      });
      const s = await syncSource(sourceId);
      remember(s.outcome === "eroare" ? "eroare" : "inregistrat", `${c.motiv}${dropped.length ? ` · ignorate: ${dropped.join("; ")}` : ""}${s.outcome === "eroare" ? ` · sincronizare: ${s.detail}` : ""}`, sourceId);
      if (s.outcome !== "eroare") {
        res.registered.push(sourceId);
        recordChange("sursa_noua", `Sursă nouă adăugată automat: ${a.titlu.replace(/\s+/g, " ").slice(0, 160)} (${c.categorie}). ${c.motiv}`, { sourceId, detail: { link: a.linkHtml, cautare: a.query } });
      }
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      res.errors.push(`${a.tipAct} ${a.numar}/${yearOf(a)}: ${msg}`);
      remember("eroare", msg);
    }
  }
  return res;
}

function markModified(sourceId: string, a: PortalAct, text: string) {
  const db = getDb();
  const loc = JSON.parse((db.prepare("SELECT locator FROM legal_sources WHERE id = ?").get(sourceId) as { locator: string }).locator);
  const arts = articlesFromText(text, Number(loc.numar), Number(loc.an));
  const rules = db.prepare("SELECT id, source_ref, status FROM rules WHERE source_id = ? AND status IN ('verificat','propus')").all(sourceId) as { id: string; source_ref: string | null; status: string }[];
  const touched = rules.filter((r) => { const n = ruleArticle(r.source_ref); return !arts || n == null || arts.includes(n); });
  const why = `${a.tipAct.toLowerCase()} nr. ${a.numar} (în vigoare ${a.dataVigoare}) pare să modifice sursa${arts ? ` (art. ${arts.join(", ")})` : ""}`;
  for (const r of touched) {
    db.prepare("UPDATE rules SET status = 'de_reverificat', verification = json_set(COALESCE(verification,'{}'), '$.motiv', ?), updated_at = datetime('now') WHERE id = ?").run(why, r.id);
    if (r.status === "verificat") recordChange("regula_scoasa", `Regula „${r.id}” a ieșit din calcule: ${why}. Se reverifică după consolidarea oficială.`, { sourceId, ruleId: r.id });
  }
  recordChange("modificare_neconsolidata", `${sourceId}: ${why}. Găsit de descoperire (titlul actului nu numește legea).`, { sourceId, detail: { link: a.linkHtml, titlu: a.titlu, articole: arts } });
}

/** Tipul actului cum îl cere căutarea (LEGE, ORDONANȚĂ DE URGENȚĂ → OUG etc.). */
function tipOf(a: PortalAct): string {
  const t = a.tipAct.toUpperCase();
  if (/URGEN/.test(t)) return "ORDONANȚĂ DE URGENȚĂ";
  return t.split(/\s+/)[0];
}

function yearOf(a: PortalAct): number {
  const m = a.titlu.replace(/\s+/g, " ").match(/nr\.\s*[\d.]+\s+din\s+.{0,40}?\b(\d{4})\b/i) ?? a.titlu.match(/din\s+.{0,30}?\b(\d{4})\b/i);
  return m ? Number(m[1]) : Number(a.dataVigoare.slice(0, 4));
}
