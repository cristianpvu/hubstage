import { getDb } from "../db.ts";
import { aiAvailable, citedAnswer, isApiError } from "../ai.ts";
import { containsQuote } from "./text.ts";
import { lang, t } from "../../i18n.ts";

// Asistentul juridic. Răspunde DOAR din articolele găsite în versiunea curentă a surselor sincronizate, iar fiecare
// afirmație trebuie să vină cu un citat. Pașii:
//   1. căutare FTS5 în articolele în vigoare (fără embeddings: în legi contează termenul exact, nu „sensul apropiat”);
//   2. articolele găsite merg la Claude ca documente; răspunsul vine cu citate exacte (citations din API, sau aceeași
//      formă cerută ca JSON când răspunde Claude Code prin punte; vezi src/server/ai.ts);
//   3. fiecare citat e verificat de noi, literal, pe textul articolului; un singur citat invalid respinge răspunsul;
//   4. fără articole relevante sau fără citate, răspunsul e „nu găsesc în surse”, nu o părere a modelului.

export type Segment = { text: string; citations: CitationOut[] };
export type CitationOut = { chunkId: number; sourceId: string; sourceTitle: string; ref: string; citedText: string; officialUrl: string | null; ok: boolean };
export type AskResult = {
  outcome: "raspuns" | "fara_surse" | "citat_invalid" | "fara_cheie" | "eroare";
  segments: Segment[];
  message?: string;
  answerId?: number;
};

type ChunkHit = { chunk_id: number; ref: string; source_id: string; text: string; title: string; official_url: string | null };

const STOP = new Set("care este sunt pentru prin despre când cand unde cum cât cat trebuie poate face fac între intre după dupa ce".split(" "));

// Textele oficiale sunt în română: o întrebare în engleză se caută după echivalentele românești ale cuvintelor-cheie.
const GLOSSARY: Record<string, string> = {
  vat: "tva", tax: "impozit", taxes: "impozit", stamp: "timbru", duty: "timbru", music: "muzical", theatre: "teatral", cinema: "cinematografic",
  deadline: "termen", deadlines: "termen", permit: "aviz", permits: "aviz", fire: "incendiu", ticket: "bilet", tickets: "bilete", show: "spectacol",
  shows: "spectacole", entertainment: "spectacole", royalty: "remuneratie", royalties: "remuneratie", copyright: "autor", performers: "interpreti",
  producers: "producatori", recordings: "fonograme", withholding: "retinut", "non-resident": "nerezident", nonresident: "nerezident",
  artist: "artist", artists: "artisti", fine: "amenda", fines: "amenda", penalty: "amenda", payment: "plata", pay: "plata", rate: "cota",
  report: "raport", declaration: "declaratie", return: "declaratie", outdoor: "aer liber", gathering: "adunari", security: "paza", "red": "crucea", cross: "rosie",
  exchange: "curs", currency: "valuta", festival: "festival", festivals: "festivaluri", city: "primarie", hall: "primarie", registration: "inregistrare",
};
const STOP_EN = new Set("what when where which does have should must need from that this with about into much many their there your".split(" "));

export function retrieve(question: string, limit = 8, sourceId?: string): ChunkHit[] {
  const terms = question
    .toLowerCase()
    .normalize("NFD").replace(/\p{Diacritic}/gu, "")
    .split(/[^a-z0-9-]+/)
    .flatMap((w) => (GLOSSARY[w] ? GLOSSARY[w].split(" ") : w.split("-")))
    .filter((t) => t.length > 3 && !STOP.has(t) && !STOP_EN.has(t))
    .map((t) => `${t.slice(0, Math.max(4, t.length - 2))}*`); // rădăcină grosieră: „timbrul” → „timbr*”
  if (!terms.length) return [];
  return getDb()
    .prepare(
      `SELECT f.chunk_id, f.ref, f.source_id, c.text, s.title, s.official_url
       FROM legal_chunks_fts f JOIN legal_chunks c ON c.id = f.chunk_id JOIN legal_sources s ON s.id = f.source_id
       WHERE legal_chunks_fts MATCH ? AND (? IS NULL OR f.source_id = ?) ORDER BY bm25(legal_chunks_fts) LIMIT ?`,
    )
    .all(terms.join(" OR "), sourceId ?? null, sourceId ?? null, limit) as ChunkHit[];
}

const SYSTEM = () => lang() === "en"
  ? `You are HubStage's legal assistant, for event organizers in Romania.
You answer only from the documents provided: articles of legislation, in their current form. The documents are in Romanian.
Every statement of fact (rates, deadlines, obligations, conditions, authorities) must rest on a quote from the documents; quotes stay exactly as written, in Romanian.
If the documents don't cover the question, or only partly, say clearly what you can't find in them instead of filling in from what you know.
Don't interpret beyond the text and don't give personalised legal advice; when the answer depends on missing details, name them.
Write in English, briefly, without headings.`
  : `Ești asistentul juridic al HubStage, pentru organizatori de evenimente din România.
Răspunzi numai pe baza documentelor primite: articole din acte normative, în forma lor în vigoare.
Fiecare afirmație de fapt (cote, termene, obligații, condiții, autorități) trebuie să se sprijine pe un citat din documente.
Dacă documentele nu acoperă întrebarea sau o acoperă doar parțial, spune clar ce nu găsești în ele, în loc să completezi din ce știi.
Nu interpreta dincolo de text și nu da sfaturi juridice personalizate; când răspunsul depinde de detalii care lipsesc, numește-le.
Scrie în română, scurt, fără titluri.`;

export async function ask(question: string, eventId?: string): Promise<AskResult> {
  const db = getDb();
  const save = (r: AskResult, extra: { answer?: string; model?: string; usage?: unknown } = {}): AskResult => {
    const cits = r.segments.flatMap((s) => s.citations);
    const id = db
      .prepare("INSERT INTO legal_answers (question, event_id, answer, citations, outcome, model, usage) VALUES (?, ?, ?, ?, ?, ?, ?)")
      .run(question, eventId ?? null, extra.answer ?? r.message ?? null, JSON.stringify(cits), r.outcome, extra.model ?? null, extra.usage ? JSON.stringify(extra.usage) : null);
    return { ...r, answerId: Number(id.lastInsertRowid) };
  };

  const hits = retrieve(question);
  if (!hits.length) {
    return save({ outcome: "fara_surse", segments: [], message: t("Nu găsesc în sursele oficiale niciun articol care să răspundă la întrebare.", "I can't find any article in the official sources that answers this question.") });
  }
  if (!aiAvailable()) {
    return save({ outcome: "fara_cheie", segments: [], message: t("Răspunsurile generate sunt oprite acum. Mai jos sunt articolele relevante.", "Generated answers are switched off right now. The relevant articles are listed below.") });
  }

  try {
    const res = await citedAnswer(SYSTEM(), hits.map((h) => ({ title: `${h.title}, ${h.ref}`, text: h.text })), question);
    if (res.refused) return save({ outcome: "eroare", segments: [], message: t("Nu am putut formula un răspuns la această întrebare.", "I couldn't put together an answer to this question.") }, { model: res.model });

    const segments: Segment[] = [];
    let invalid = 0, valid = 0;
    for (const seg of res.segments) {
      const citations: CitationOut[] = seg.citations.map((c) => {
        const h = hits[c.documentIndex];
        const ok = Boolean(h) && containsQuote(h.text, c.citedText);
        ok ? valid++ : invalid++;
        return { chunkId: h?.chunk_id ?? -1, sourceId: h?.source_id ?? "?", sourceTitle: h?.title ?? "?", ref: h?.ref ?? "?", citedText: c.citedText, officialUrl: h?.official_url ?? null, ok };
      });
      segments.push({ text: seg.text, citations });
    }
    const answer = segments.map((s) => s.text).join("");
    const meta = { answer, model: res.model, usage: res.usage };

    if (invalid > 0) return save({ outcome: "citat_invalid", segments, message: t(`${invalid} citat(e) nu se regăsesc literal în sursă; răspunsul nu e afișat ca valid.`, `${invalid} quote(s) don't appear word for word in the source, so the answer isn't shown as valid.`) }, meta);
    if (valid === 0) return save({ outcome: "fara_surse", segments, message: t("Răspunsul nu are niciun citat din surse, deci nu îl considerăm valid.", "The answer has no quotes from the sources, so we don't treat it as valid.") }, meta);
    return save({ outcome: "raspuns", segments }, meta);
  } catch (e) {
    const message = isApiError(e) ? `Claude API ${e.status}: ${e.message}` : e instanceof Error ? e.message : String(e);
    return save({ outcome: "eroare", segments: [], message });
  }
}
