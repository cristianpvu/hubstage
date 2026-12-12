import { createHash } from "node:crypto";

// Textul juridic trebuie comparat și citat exact. De aceea totul trece prin aceeași normalizare înainte de hash,
// de tăiere pe articole și de verificarea citatelor: altfel un „ş” cu sedilă sau un spațiu dublu ar face ca un citat
// corect să pară fals, sau o lege neschimbată să pară modificată.

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };

export function decodeEntities(s: string): string {
  return s
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
    .replace(/&([a-z]+);/gi, (m, n) => ENTITIES[n.toLowerCase()] ?? m);
}

export function htmlToText(html: string): string {
  return decodeEntities(
    html
      .replace(/<(script|style)[\s\S]*?<\/\1>/gi, " ")
      .replace(/<br\s*\/?>/gi, "\n")
      .replace(/<\/(p|div|li|tr|h\d|span class="S_ART[^"]*")>/gi, "\n")
      .replace(/<[^>]+>/g, " "),
  );
}

/** Forma canonică: NFC, ș/ț cu virgulă, ghilimele simple, spații strânse, rânduri goale eliminate. */
export function normalize(s: string): string {
  return s
    .normalize("NFC")
    .replace(/ş/g, "ș").replace(/Ş/g, "Ș").replace(/ţ/g, "ț").replace(/Ţ/g, "Ț")
    .replace(/[„“”«»]/g, '"').replace(/[‘’]/g, "'")
    .replace(/[ \t ]+/g, " ")
    .split("\n").map((l) => l.trim()).filter(Boolean).join("\n");
}

/** Pentru comparat citate: ca normalize, dar și fără rupturi de rând și fără majuscule. */
export function comparable(s: string): string {
  return normalize(s).replace(/\s+/g, " ").toLowerCase();
}

export function sha256(s: string): string {
  return createHash("sha256").update(s).digest("hex");
}

/**
 * Citatul apare literal (după normalizare) în text? Aceasta e verificarea care decide dacă o citare e validă.
 * Un citat poate avea mai multe bucăți din același act, separate prin „[...]” sau „(...)”: fiecare bucată trebuie să
 * apară literal și să aibă cel puțin 12 caractere (o bucată scurtă nu dovedește nimic).
 */
export function containsQuote(text: string, quote: string): boolean {
  return quoteIn(comparable(text), quote);
}

/** Ca containsQuote, pe un text deja trecut prin comparable() (o lege lungă se normalizează o singură dată). */
export function quoteIn(hay: string, quote: string): boolean {
  const parts = quote.split(/\s*(?:\[\s*(?:\.\.\.|…)\s*\]|\(\s*(?:\.\.\.|…)\s*\))\s*/).map(comparable).filter(Boolean);
  if (!parts.length) return false;
  return parts.every((q) => q.length >= 12 && hay.includes(q));
}

export type Chunk = { ref: string; text: string };

/** Crește la orice schimbare în chunkByArticle: sursele existente se reindexează automat (sync.reindexIfNeeded). */
export const CHUNKER_VERSION = 2;

/**
 * Taie un act pe articole („Articolul 12” / „Art. 12”). Ce e înainte de primul articol devine „preambul”.
 * Un articol foarte lung se împarte pe alineate, ca un citat să trimită la o bucată mică, ușor de verificat de un om.
 */
export function chunkByArticle(text: string, maxLen = 4000): Chunk[] {
  const lines = normalize(text).split("\n");
  const out: Chunk[] = [];
  let ref = "preambul";
  let buf: string[] = [];
  const flush = () => {
    const body = buf.join("\n").trim();
    if (body) out.push(...splitLong(ref, body, maxLen));
    buf = [];
  };
  for (const line of lines) {
    // Titlul unui articol: românește („Articolul 5”, „Art. 5”), în actele UE în engleză („Article 53”), în germană („Artikel 3”).
    const m = line.match(/^(?:Articolul|Art\.|Article|Artikel)\s*(\d+(?:\^\d+)?[a-z]?)\b/i);
    if (m) {
      flush();
      ref = `art. ${m[1]}`;
    }
    buf.push(line);
  }
  flush();
  return out;
}

/**
 * Un articol (sau un act fără articole: norme, metodologii) prea lung se împarte pe alineate, apoi, dacă tot e prea
 * lung, pe bucăți de câteva mii de caractere, la capăt de rând. Niciun text nu se pierde: tot ce e în act trebuie să
 * poată fi găsit și citat.
 */
function splitLong(ref: string, body: string, maxLen: number): Chunk[] {
  if (body.length <= maxLen) return [{ ref, text: body }];
  const out: Chunk[] = [];
  for (const p of body.split(/\n(?=\(\d+\))/)) {
    const alin = p.match(/^\((\d+)\)/);
    const r = alin ? `${ref} alin. (${alin[1]})` : ref;
    if (p.length <= maxLen) { out.push({ ref: r, text: p }); continue; }
    let buf = "", k = 1;
    for (const line of p.split("\n")) {
      if (buf && buf.length + line.length + 1 > maxLen) { out.push({ ref: `${r} (partea ${k++})`, text: buf }); buf = ""; }
      buf = buf ? `${buf}\n${line}` : line;
    }
    if (buf) out.push({ ref: k > 1 ? `${r} (partea ${k})` : r, text: buf });
  }
  return out;
}
