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
  const parts = quote.split(/\s*(?:\[\s*(?:\.\.\.|…)\s*\]|\(\s*(?:\.\.\.|…)\s*\))\s*/).map(comparable).filter(Boolean);
  if (!parts.length) return false;
  const hay = comparable(text);
  return parts.every((q) => q.length >= 12 && hay.includes(q));
}

export type Chunk = { ref: string; text: string };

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
    const m = line.match(/^(?:Articolul|Art\.)\s*(\d+(?:\^\d+)?)\b/i);
    if (m) {
      flush();
      ref = `art. ${m[1]}`;
    }
    buf.push(line);
  }
  flush();
  return out;
}

function splitLong(ref: string, body: string, maxLen: number): Chunk[] {
  if (body.length <= maxLen) return [{ ref, text: body }];
  const parts = body.split(/\n(?=\(\d+\))/);
  return parts.map((p) => {
    const alin = p.match(/^\((\d+)\)/);
    return { ref: alin ? `${ref} alin. (${alin[1]})` : ref, text: p.slice(0, maxLen * 2) };
  });
}
