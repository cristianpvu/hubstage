import { z } from "zod";
import { getDb } from "../db.ts";
import { aiAvailable, structured } from "../ai.ts";
import { containsQuote } from "./text.ts";
import { retrieve } from "./ask.ts";
import { checkFreshness } from "./freshness.ts";
import type { RuleRow } from "./rules.ts";
import { jurisdictionSql } from "./jurisdiction-scope.ts";

// Verificarea automată a unei reguli, în locul confirmării de mână. O regulă intră în calcule doar dacă trec TOȚI pașii:
//
//   1. Sursa e la zi (freshness.ts: consolidare recentă, sau fără acte modificatoare / decizii CCR admise după ea).
//   2. Cititorul A găsește în articolele în vigoare pasajul care stabilește regula: citat, articol, valoare, domeniu.
//   3. Citatul lui A există literal în textul oficial curent (cod, nu AI).
//   4. Fiecare număr din valoare apare în citat (cod): un „5%” trebuie să fie scris în lege, nu dedus.
//   5. Cititorul B, independent și „orb” (nu vede răspunsul lui A), citește aceleași articole și ajunge la aceeași
//      valoare și același domeniu de aplicare, cu propriul citat, tot literal.
//
// Dacă un pas pică, regula NU intră în calcule: rămâne în coada echipei HubStage cu motivul exact (status „propus”).
// Organizatorii nu confirmă niciodată reguli. Totul se reia singur după fiecare sincronizare care schimbă sursa.

export const EVENT_KINDS = ["toate", "concert", "festival", "teatru", "film", "conferinta", "sport"] as const;

const Reading = z.object({
  gasit: z.boolean().describe("true doar dacă articolele stabilesc explicit regula"),
  citat: z.string().describe("pasajul copiat exact, caracter cu caracter; gol dacă gasit=false"),
  articol: z.string().describe('ex. "art. 20 alin. (1)"; gol dacă nu reiese'),
  valoare_json: z.string().describe("valoarea regulii ca obiect JSON, cu cheile din instrucțiuni; gol dacă nu reiese"),
  domeniu: z.array(z.enum(EVENT_KINDS)).describe(
    'la ce tipuri de evenimente se aplică, strict după text; ["toate"] dacă textul nu restrânge. Tipurile HubStage: ' +
    "concert (spectacol muzical), festival (mai multe spectacole, de obicei muzicale; include-l când textul se aplică " +
    "spectacolelor muzicale sau artistice în general), teatru, film, conferinta, sport.",
  ),
  observatii: z.string().describe("condiții, excepții, ambiguități; gol dacă nimic"),
});
type Reading = z.infer<typeof Reading>;

// Forma valorii, pe tip de regulă. Aceleași chei sunt citite de calc/taxe.ts.
const VALUE_SHAPE: Record<string, string> = {
  cota:
    '{"procent": număr} plus, după text: "se_adauga_la_pret": true dacă legea spune că se adaugă la preț; "baza": "pret_bilet" ' +
    'dacă se aplică la prețul biletului, "incasari_fara_tva" dacă la încasări fără TVA. Dacă legea dă doar o cotă maximă ' +
    '(„de până la”), folosește {"procent_max": număr} în loc de "procent". Dacă cota depinde de tranșe ale bazei (un tabel ' +
    'cu „până la X lei: a%, între X și Y: b%”), folosește {"trepte": [{"pana_la": X, "procent": a}, ..., {"pana_la": null, ' +
    '"procent": z}], "mod_trepte": "pe_transe" dacă fiecare tranșă are cota ei sau "pe_total" dacă întreaga bază ia cota ' +
    'treptei în care cade, plus "baza"}. Valorile în lei ca numere (500000, nu „500.000”).',
  suma_fixa: '{"lei_per_bilet": număr}',
  curs:
    '{"zi": "ziua_vanzarii"} dacă se folosește cursul BNR din ziua în care se încasează / se face livrarea, sau ' +
    '{"zi": "ziua_bancara_anterioara"} dacă se folosește cursul comunicat de BNR în ziua bancară anterioară.',
  termen: '{"zi": număr, "luna": "urmatoare" | "trimestru_urmator" | ...} — termenul de plată / depunere, cum îl scrie legea ' +
    '(pentru „ultima zi a lunii X a anului următor”: {"zi": "ultima", "luna": "<luna, ca în text>", "an": "urmator"}); ' +
    'dacă textul are o excepție pentru luna decembrie, adaugă "exceptie_decembrie": {"zi": număr, "luna": "ianuarie"}; ' +
    'dacă termenul e în zile de la eveniment, {"zile_dupa": număr}; în zile lucrătoare, {"zile_lucratoare_dupa": număr}; dacă textul dă doar periodicitatea virării, fără zi (ex. „virate trimestrial”), {"periodicitate": "trimestrial"}',
  cerinta: '{"obligatoriu": true} plus, dacă textul le dă, condițiile (ex. "capacitate_minima": număr)',
  prag: '{"valoare": număr, "unitate": "..."}',
};

const READER_A =
  "Ești jurist și citești articole din legislația în vigoare (a României, a UE sau a altei țări, în limba originală). Găsești pasajul care stabilește regula cerută și îl " +
  "copiezi exact, fără reformulări. Extragi valoarea strict din text: niciun număr care nu e scris acolo. Spui la ce tipuri " +
  "de evenimente se aplică, tot strict după text. Dacă articolele nu stabilesc explicit regula, gasit=false.";
const READER_B =
  "Ești un al doilea jurist, care verifică independent. Citești articolele și răspunzi la întrebare doar din ele: pasajul " +
  "exact, valoarea strict din text, domeniul de aplicare strict din text. Nu presupui și nu completezi. Dacă articolele " +
  "nu răspund explicit, gasit=false.";

export type AutoVerifyResult = { ruleId: string; status: "verificat" | "in_coada" | "sarit"; reason: string };

// Numerele din text, în formatul românesc: „500.000” = 500000, „6,5” = 6.5.
export const numbersIn = (s: string) => new Set(
  (s.match(/\d{1,3}(?:\.\d{3})+(?:,\d+)?|\d+(?:,\d+)?/g) ?? []).map((n) => Number(n.replace(/\./g, "").replace(",", "."))),
);
const NUMERIC_KEYS = ["procent", "procent_max", "lei_per_bilet", "zi", "zile_dupa", "zile_lucratoare_dupa", "valoare", "capacitate_minima"];

function parseValue(s: string): Record<string, unknown> | null {
  try {
    const v = JSON.parse(s);
    return v && typeof v === "object" && !Array.isArray(v) ? v : null;
  } catch {
    return null;
  }
}

/** Cele două citiri spun același lucru? Comparăm cifrele, „se adaugă la preț” și domeniul. */
const tiersKey = (v: Record<string, unknown>) => JSON.stringify(
  ((v.trepte as { pana_la: number | null; procent: number }[] | undefined) ?? [])
    .map((t) => [t.pana_la == null ? null : Number(t.pana_la), Number(t.procent)])
    .sort((x, y) => (x[0] ?? Infinity) - (y[0] ?? Infinity)),
);

export function agree(a: Record<string, unknown>, b: Record<string, unknown>, da: string[], db: string[]): string | null {
  if (tiersKey(a) !== tiersKey(b)) return `treptele diferă: ${tiersKey(a)} vs ${tiersKey(b)}`;
  if ((a.trepte || b.trepte) && a.mod_trepte !== b.mod_trepte) return `modul treptelor: ${a.mod_trepte ?? "—"} vs ${b.mod_trepte ?? "—"}`;
  for (const k of NUMERIC_KEYS) {
    if ((a[k] ?? null) !== (b[k] ?? null) && Number(a[k]) !== Number(b[k])) return `${k}: ${a[k] ?? "—"} vs ${b[k] ?? "—"}`;
  }
  if (Boolean(a.se_adauga_la_pret) !== Boolean(b.se_adauga_la_pret)) return "dacă se adaugă la preț";
  const norm = (d: string[]) => (d.includes("toate") || !d.length ? ["toate"] : [...d].sort()).join(",");
  if (norm(da) !== norm(db)) return `domeniu: ${norm(da)} vs ${norm(db)}`;
  return null;
}

/** Fiecare număr din valoare trebuie să fie scris în citat. */
export function numbersBackedByQuote(value: Record<string, unknown>, quote: string): string | null {
  const inQuote = numbersIn(quote);
  for (const t of (value.trepte as { pana_la: number | null; procent: number }[] | undefined) ?? []) {
    if (t.pana_la != null && !inQuote.has(Number(t.pana_la))) return `pragul ${t.pana_la} nu apare în citat`;
    if (!inQuote.has(Number(t.procent))) return `cota ${t.procent}% nu apare în citat`;
  }
  for (const k of NUMERIC_KEYS) {
    if (value[k] == null) continue;
    // „ultima zi a lunii…”: o valoare în cuvinte trebuie să fie scrisă ca atare în citat.
    if (typeof value[k] === "string" && Number.isNaN(Number(value[k]))) {
      if (!quote.toLowerCase().includes(String(value[k]).toLowerCase())) return `${k} = ${value[k]} nu apare în citat`;
      continue;
    }
    if (!inQuote.has(Number(value[k]))) return `${k} = ${value[k]} nu apare în citat`;
  }
  return null;
}

export async function autoVerifyRule(ruleId: string): Promise<AutoVerifyResult> {
  const db = getDb();
  const r = db.prepare("SELECT * FROM rules WHERE id = ?").get(ruleId) as RuleRow | undefined;
  const event = (action: string, detail: string) =>
    db.prepare("INSERT INTO rule_events (rule_id, actor, action, detail) VALUES (?, 'automat', ?, ?)").run(ruleId, action, detail);
  const queue = (reason: string, verification: unknown): AutoVerifyResult => {
    const versiune = r?.source_id ? (db.prepare("SELECT id FROM legal_source_versions WHERE source_id = ? AND is_current = 1").get(r.source_id) as { id: number } | undefined)?.id ?? null : null;
    const prev = r?.verification ? (JSON.parse(r.verification) as { rezultat?: string; incercari?: number; versiune?: number | null }) : {};
    const incercari = prev.rezultat === "in_coada" && prev.versiune === versiune ? (prev.incercari ?? 1) + 1 : 1;
    db.prepare("UPDATE rules SET status = CASE WHEN status = 'verificat' THEN status ELSE 'propus' END, verification = ?, updated_at = datetime('now') WHERE id = ?")
      .run(JSON.stringify({ rezultat: "in_coada", motiv: reason, la: new Date().toISOString(), versiune, incercari, ...(verification as object) }), ruleId);
    event("in_coada", reason);
    return { ruleId, status: "in_coada", reason };
  };

  if (!r?.source_id) return { ruleId, status: "sarit", reason: "regula nu are sursă" };
  if (r.status === "verificat") return { ruleId, status: "sarit", reason: "deja verificată" };
  if (!aiAvailable()) return { ruleId, status: "sarit", reason: "AI oprit" };
  const v = db.prepare("SELECT id, text FROM legal_source_versions WHERE source_id = ? AND is_current = 1").get(r.source_id) as { id: number; text: string } | undefined;
  if (!v) return { ruleId, status: "sarit", reason: "sursa nu e sincronizată" };

  // 1. Sursa e la zi?
  const fresh = await checkFreshness(r.source_id);
  if (!fresh.ok) return queue(`sursa poate fi depășită: ${fresh.detail}`, { prospetime: fresh.detail });

  // Articolele numite în indiciu sau în referință („art. 224 alin. (4)”) se aduc direct, înaintea căutării după cuvinte:
  // căutarea poate rata un articol lung cu multe cote. Indiciul doar alege ce se citește; verificarea rămâne aceeași.
  const named = refsIn(`${r.source_ref ?? ""} ${r.note ?? ""}`).flatMap((ref) => getDb().prepare(
    `SELECT c.id chunk_id, c.ref, c.source_id, c.text FROM legal_chunks c WHERE c.source_id = ? AND (c.ref = ? OR (? = 0 AND c.ref LIKE ? || '%')) ORDER BY c.id LIMIT 6`,
  ).all(r.source_id, ref.full, ref.alin ? 1 : 0, ref.art) as { chunk_id: number; ref: string; source_id: string; text: string }[]);
  const found = retrieve(`${r.label} ${r.source_ref ?? ""} ${r.note ?? ""}`, 12, r.source_id);
  const hits = [...named, ...found].filter((h, i, all) => all.findIndex((x) => x.chunk_id === h.chunk_id) === i).slice(0, 16);
  if (!hits.length) return queue("niciun articol din sursă nu se potrivește cu regula", { prospetime: fresh.detail });
  const docs = hits.map((h) => ({ title: `${r.source_id}, ${h.ref}`, text: h.text }));
  const question = `Regula: ${r.label} (tip: ${r.kind}).\nForma valorii: ${VALUE_SHAPE[r.kind] ?? "obiect JSON"}.`;

  // 2–5. Două citiri independente (în paralel), apoi verificările de cod. Un cititor al cărui citat nu e literal
  // primește o singură reîncercare (modelele mai strică un spațiu sau o virgulă la copiere); verificarea rămâne aceeași.
  const read = async (system: string, prompt: string): Promise<Reading | null> => {
    const first = await structured(system, docs, prompt, Reading);
    if (!first?.gasit || containsQuote(v.text, first.citat)) return first;
    return structured(system, docs, `${prompt}\n\nAtenție: citatul tău anterior nu se regăsește literal în articole. ` +
      "Copiază pasajul exact, caracter cu caracter; dacă folosești bucăți din locuri diferite, separă-le cu [...].", Reading);
  };
  const [a, b] = await Promise.all([
    read(READER_A, `${question}\nIndiciu (poate fi greșit): ${r.note ?? "—"}`),
    read(READER_B, question),
  ]);
  const trace = { prospetime: fresh.detail, cititor_a: a, cititor_b: b, articole: hits.map((h) => h.ref) };
  if (!a || !b) return queue("unul dintre cititori nu a răspuns în forma cerută", trace);
  if (!a.gasit || !b.gasit) return queue(`articolele nu stabilesc explicit regula (${(!a.gasit ? a : b).observatii || "fără detalii"})`, trace);
  if (!containsQuote(v.text, a.citat)) return queue("citatul cititorului A nu apare literal în lege", trace);
  if (!containsQuote(v.text, b.citat)) return queue("citatul cititorului B nu apare literal în lege", trace);
  const va = parseValue(a.valoare_json), vb = parseValue(b.valoare_json);
  if (!va || !vb) return queue("valoarea nu e un obiect JSON valid", trace);
  const unbacked = numbersBackedByQuote(va, a.citat);
  if (unbacked) return queue(unbacked, trace);
  const diff = agree(va, vb, a.domeniu, b.domeniu);
  if (diff) return queue(`cititorii nu sunt de acord: ${diff}`, trace);

  const scope = a.domeniu.includes("toate") ? [] : a.domeniu;
  db.prepare(
    `UPDATE rules SET status = 'verificat', quote = ?, source_ref = COALESCE(NULLIF(?, ''), source_ref), value = ?,
       applies_when = ?, verified_on_version = ?, verified_by = 'verificare automată', verified_at = datetime('now'),
       verification = ?, updated_at = datetime('now') WHERE id = ?`,
  ).run(
    a.citat, a.articol, JSON.stringify(va), JSON.stringify(scope.length ? { tipuri: scope } : {}), v.id,
    JSON.stringify({ rezultat: "verificat", la: new Date().toISOString(), pasi: ["sursă la zi", "citat literal (A și B)", "cifre scrise în citat", "doi cititori independenți de acord"], ...trace }),
    ruleId,
  );
  event("verificat", `${a.articol}: "${a.citat.slice(0, 160)}"`);
  return { ruleId, status: "verificat", reason: `${a.articol}${scope.length ? ` · doar ${scope.join(", ")}` : ""}` };
}

/** Referințele de articol dintr-un text: „art. 224 alin. (4) lit. d)” → { art: "art. 224", full: "art. 224 alin. (4)" }. */
export function refsIn(text: string): { art: string; full: string; alin: boolean }[] {
  const out: { art: string; full: string; alin: boolean }[] = [];
  for (const m of text.matchAll(/art\.\s*(\d+(?:\^\d+)?)(?:\s*alin\.\s*\((\d+(?:\^\d+)?)\))?/gi)) {
    const art = `art. ${m[1]}`;
    const full = m[2] ? `${art} alin. (${m[2]})` : art;
    if (!out.some((x) => x.full === full)) out.push({ art, full, alin: !!m[2] });
  }
  return out.slice(0, 4);
}

/** Pauza până la reîncercare: 1h, 2h, 4h, 8h, apoi o dată pe zi (două citiri AI pot să nu cadă de acord o dată, din întâmplare). */
export const retryAfterMs = (incercari: number) => Math.min(24, 2 ** Math.max(0, incercari - 1)) * 3600 * 1000;

/**
 * Regulile de verificat: toate cele neverificate și de reverificat; cele deja în coadă doar dacă sursa lor s-a schimbat
 * de la ultima încercare sau a trecut pauza de reîncercare (altfel ciclul orar ar cere aceleași citiri AI din nou, degeaba).
 */
export async function autoVerifyPending(opts: { includeQueued?: boolean } = {}): Promise<AutoVerifyResult[]> {
  const db = getDb();
  const rows = db.prepare(
    `SELECT r.id, r.status, r.verification, v.id AS current_version FROM rules r
     LEFT JOIN legal_source_versions v ON v.source_id = r.source_id AND v.is_current = 1
     WHERE r.status IN ('neverificat','propus','de_reverificat') AND ${jurisdictionSql("r.jurisdiction")} ORDER BY r.id`,
  ).all() as { id: string; status: string; verification: string | null; current_version: number | null }[];
  const ids = rows.filter((r) => {
    if (r.status !== "propus" || opts.includeQueued) return true;
    const v = r.verification ? (JSON.parse(r.verification) as { la?: string; versiune?: number | null; incercari?: number }) : {};
    const sourceChanged = v.versiune == null || v.versiune !== r.current_version;
    const old = !v.la || Date.now() - new Date(v.la).getTime() > retryAfterMs(v.incercari ?? 1) - 5 * 60_000;
    return sourceChanged || old;
  }).map((r) => r.id);
  const out: AutoVerifyResult[] = [];
  for (const id of ids) {
    try {
      out.push(await autoVerifyRule(id));
    } catch (e) {
      out.push({ ruleId: id, status: "sarit", reason: e instanceof Error ? e.message : String(e) });
    }
  }
  return out;
}
