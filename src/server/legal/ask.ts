import Anthropic from "@anthropic-ai/sdk";
import { getDb } from "../db.ts";
import { ai, hasKey, MODEL, FALLBACK } from "../ai.ts";
import { containsQuote } from "./text.ts";

// Asistentul juridic. Răspunde DOAR din articolele găsite în versiunea curentă a surselor sincronizate, iar fiecare
// afirmație trebuie să vină cu un citat. Pașii:
//   1. căutare FTS5 în articolele în vigoare (fără embeddings: în legi contează termenul exact, nu „sensul apropiat”);
//   2. articolele găsite merg la Claude ca documente cu citations activate (API-ul întoarce citatul exact și poziția);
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

export function retrieve(question: string, limit = 8): ChunkHit[] {
  const terms = question
    .toLowerCase()
    .normalize("NFD").replace(/\p{Diacritic}/gu, "")
    .split(/[^a-z0-9]+/)
    .filter((t) => t.length > 3 && !STOP.has(t))
    .map((t) => `${t.slice(0, Math.max(4, t.length - 2))}*`); // rădăcină grosieră: „timbrul” → „timbr*”
  if (!terms.length) return [];
  return getDb()
    .prepare(
      `SELECT f.chunk_id, f.ref, f.source_id, c.text, s.title, s.official_url
       FROM legal_chunks_fts f JOIN legal_chunks c ON c.id = f.chunk_id JOIN legal_sources s ON s.id = f.source_id
       WHERE legal_chunks_fts MATCH ? ORDER BY bm25(legal_chunks_fts) LIMIT ?`,
    )
    .all(terms.join(" OR "), limit) as ChunkHit[];
}

const SYSTEM = `Ești asistentul juridic al HubStage, pentru organizatori de evenimente din România.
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
    return save({ outcome: "fara_surse", segments: [], message: "Nu găsesc în sursele sincronizate niciun articol care să răspundă la întrebare." });
  }
  if (!hasKey()) {
    return save({ outcome: "fara_cheie", segments: [], message: "Lipsește ANTHROPIC_API_KEY. Articolele relevante sunt listate mai jos, fără răspuns generat." });
  }

  const documents: Anthropic.Beta.BetaContentBlockParam[] = hits.map((h) => ({
    type: "document",
    source: { type: "text", media_type: "text/plain", data: h.text },
    title: `${h.title}, ${h.ref}`,
    citations: { enabled: true },
  }));

  try {
    const res = await ai().beta.messages.create({
      model: MODEL,
      max_tokens: 4000,
      thinking: { type: "adaptive" },
      output_config: { effort: "high" },
      system: SYSTEM,
      messages: [{ role: "user", content: [...documents, { type: "text", text: question }] }],
      ...FALLBACK,
    });

    if (res.stop_reason === "refusal") return save({ outcome: "eroare", segments: [], message: "Cererea a fost refuzată de model." }, { model: res.model });

    const segments: Segment[] = [];
    let invalid = 0, valid = 0;
    for (const block of res.content) {
      if (block.type !== "text") continue;
      const citations: CitationOut[] = (block.citations ?? []).flatMap((c) => {
        if (c.type !== "char_location") return [];
        const h = hits[c.document_index];
        const ok = Boolean(h) && containsQuote(h.text, c.cited_text);
        ok ? valid++ : invalid++;
        return [{ chunkId: h?.chunk_id ?? -1, sourceId: h?.source_id ?? "?", sourceTitle: h?.title ?? "?", ref: h?.ref ?? "?", citedText: c.cited_text, officialUrl: h?.official_url ?? null, ok }];
      });
      segments.push({ text: block.text, citations });
    }
    const answer = segments.map((s) => s.text).join("");
    const meta = { answer, model: res.model, usage: res.usage };

    if (invalid > 0) return save({ outcome: "citat_invalid", segments, message: `${invalid} citat(e) nu se regăsesc literal în sursă; răspunsul nu e afișat ca valid.` }, meta);
    if (valid === 0) return save({ outcome: "fara_surse", segments, message: "Răspunsul nu are niciun citat din surse, deci nu îl considerăm valid." }, meta);
    return save({ outcome: "raspuns", segments }, meta);
  } catch (e) {
    const message = e instanceof Anthropic.APIError ? `Claude API ${e.status}: ${e.message}` : e instanceof Error ? e.message : String(e);
    return save({ outcome: "eroare", segments: [], message });
  }
}
