import { readFileSync } from "node:fs";
import path from "node:path";
import { aiAvailable, citedAnswer } from "./ai.ts";
import { ask, type AskResult } from "./legal/ask.ts";
import { containsQuote } from "./legal/text.ts";
import { getDb } from "./db.ts";
import { lang, t, type Lang } from "../i18n.ts";
import { ruleLabel } from "../i18n-data.ts";

// Asistentul HubStage. Două surse, niciuna „din capul modelului”:
//   • platforma: ghidul nostru (data/ajutor/ghid.json), scris după cum funcționează codul;
//   • birocrație, taxe, termene, avize: asistentul juridic (legal/ask.ts), doar din textele oficiale sincronizate, cu
//     fiecare citat verificat literal.
// Fără AI, întrebările despre platformă primesc secțiunile potrivite din ghid (răspuns sigur, doar mai lung).

export type GuideSection = { id: string; pagina: string; titlu: string; text: string; intrebari: string[] };
const cache: Partial<Record<Lang, GuideSection[]>> = {};
/** Ghidul în limba interfeței (ghid.json în română, ghid.en.json în engleză, cu aceleași secțiuni). */
export function guide(): GuideSection[] {
  const l = lang();
  return (cache[l] ??= (JSON.parse(readFileSync(path.join(process.cwd(), `data/ajutor/${l === "ro" ? "ghid.json" : "ghid.en.json"}`), "utf8")) as { sectiuni: GuideSection[] }).sectiuni);
}

/** Secțiunile ghidului pentru pagina deschisă (după calea din URL). */
export function sectionsFor(pathname: string): GuideSection[] {
  const p = pathname.replace(/\/+$/, "");
  const exact = guide().filter((s) => p.endsWith(s.pagina) || (s.pagina === "/evenimente" && p === "/evenimente"));
  return exact.length ? exact : guide().filter((s) => s.id === "evenimente");
}

const bare = (s: string) => s.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "");
const STOP = new Set(("care este sunt pentru prin despre cand unde cum cat trebuie poate face fac intre dupa asta acest aceasta unui unei din la pe cu si sau ce de un o in nu ma mi imi am ai are " +
  "the and for with what when where how does can should from that this are you your have about into which who why").split(" "));
const words = (s: string) => bare(s).split(/[^a-z0-9]+/).filter((w) => w.length > 2 && !STOP.has(w));

export function retrieveGuide(q: string, limit = 3): GuideSection[] {
  const qw = words(q);
  if (!qw.length) return [];
  return guide()
    .map((s) => {
      const t = words(`${s.titlu} ${s.titlu} ${s.text} ${s.intrebari.join(" ")}`);
      const score = qw.reduce((a, w) => a + t.filter((x) => x === w || (w.length > 4 && x.startsWith(w.slice(0, 5)))).length, 0);
      return { s, score };
    })
    .filter((x) => x.score > 0).sort((a, b) => b.score - a.score).slice(0, limit).map((x) => x.s);
}

// Întrebări de lege și birocrație: merg la textele oficiale. Restul sunt despre platformă.
const LEGAL = /\b(lege|legea|legal|ordonan|hotar|cod(ul)? fiscal|tva|tax[aăe]|timbru|impozit|ucmr|credidam|upfr|anaf|isu|primari|aviz|autoriza|declara[tț]i|termen|amend|sanc[tț]iun|obliga[tț]i|cot[aăe]|procent|drept(uri)? de autor|crucea ro|spectacol|contract|factur|e-factura|bilet(e)? (fiscal|înregistr)|re[tț]inut la surs|nereziden|law|vat|tax(es)?|stamp duty|royalt|permit|deadline|fine|penalt|withholding|non-resident|copyright|invoice)/i;
export const isLegal = (q: string) => LEGAL.test(q) && !/\b(hubstage|pagina|butonul|ecranul|unde (văd|gasesc|găsesc)|cum (adaug|import|încarc|incarc|trimit|export)|page|button|screen|where (do i|can i) (see|find)|how (do|can) i (add|import|upload|send|export))\b/i.test(q);

export type HelpAnswer =
  | { kind: "ghid"; mode: "ai" | "sectiuni"; segments: { text: string; refs: { id: string; titlu: string; citat: string }[] }[]; sections: GuideSection[] }
  | { kind: "lege"; legal: AskResult; sections: GuideSection[]; rules: VerifiedRule[] }
  | { kind: "nimic"; message: string };

const SYSTEM = () => lang() === "ro"
  ? `Ești asistentul HubStage, back-office-ul organizatorilor de evenimente. Răspunzi în română, scurt și practic,
doar din documentele date (ghidul platformei). Fiecare afirmație trebuie să aibă un citat exact din documente. Spune pe ce
pagină și ce buton folosește organizatorul. Dacă documentele nu răspund, spune că nu știi; nu inventa funcții.`
  : `You are the HubStage assistant, the back office for event organizers. Answer in English, briefly and practically,
only from the documents given (the platform guide). Every statement must have an exact quote from the documents. Say which
page and which button the organizer uses. If the documents don't answer it, say you don't know; don't invent features.`;

export type VerifiedRule = { id: string; label: string; value: string; ref: string | null; quote: string; source: string; url: string | null };
/** Regulile verificate care se potrivesc întrebării: valoarea, articolul și citatul exact, cu linkul la textul oficial. */
export function verifiedRulesFor(q: string, limit = 3): VerifiedRule[] {
  const qw = words(q);
  if (!qw.length) return [];
  const rows = getDb().prepare(
    `SELECT r.id, r.label, r.value, r.source_ref ref, r.quote, s.title source, s.official_url url FROM rules r JOIN legal_sources s ON s.id = r.source_id
     WHERE r.status = 'verificat' AND r.quote IS NOT NULL`,
  ).all() as VerifiedRule[];
  return rows.map((r) => {
    const t = words(`${r.label} ${r.label} ${r.id.replace(/[.-]/g, " ")} ${r.quote}`);
    return { r, score: qw.reduce((a, w) => a + t.filter((x) => x === w || (w.length > 4 && x.startsWith(w.slice(0, 5)))).length, 0) };
  }).filter((x) => x.score > 1).sort((a, b) => b.score - a.score).slice(0, limit).map((x) => ({ ...x.r, label: ruleLabel(x.r.id, x.r.label) }));
}

export async function helpAnswer(q: string, eventId?: string): Promise<HelpAnswer> {
  const question = q.trim().slice(0, 500);
  if (question.length < 3) return { kind: "nimic", message: t("Scrie o întrebare.", "Type a question.") };
  const hits = retrieveGuide(question);
  if (isLegal(question)) return { kind: "lege", legal: await ask(question, eventId), sections: hits, rules: verifiedRulesFor(question) };
  if (!hits.length) {
    // Poate e totuși o întrebare de lege formulată altfel: încercăm sursele oficiale.
    const legal = await ask(question, eventId);
    if (legal.outcome === "raspuns") return { kind: "lege", legal, sections: [], rules: [] };
    return { kind: "nimic", message: t("Nu găsesc asta în ghidul HubStage și nici în sursele oficiale. Încearcă să o formulezi altfel sau alege o întrebare sugerată.", "I can't find this in the HubStage guide or the official sources. Try rephrasing it or pick a suggested question.") };
  }
  if (!aiAvailable()) return { kind: "ghid", mode: "sectiuni", segments: [], sections: hits.slice(0, 1) };
  try {
    const res = await citedAnswer(SYSTEM(), hits.map((h) => ({ title: h.titlu, text: h.text })), question);
    const segments = res.segments.map((s) => ({
      text: s.text,
      refs: s.citations.map((c) => ({ id: hits[c.documentIndex]?.id ?? "?", titlu: hits[c.documentIndex]?.titlu ?? "?", citat: c.citedText, ok: Boolean(hits[c.documentIndex]) && containsQuote(hits[c.documentIndex].text, c.citedText) })),
    }));
    const all = segments.flatMap((s) => s.refs);
    // Același principiu ca la lege: un citat care nu e în ghid sau un răspuns fără citate nu se arată.
    if (!all.length || all.some((r) => !r.ok)) return { kind: "ghid", mode: "sectiuni", segments: [], sections: hits.slice(0, 1) };
    return { kind: "ghid", mode: "ai", segments: segments.map((s) => ({ text: s.text, refs: s.refs.map(({ ok: _o, ...r }) => r) })), sections: hits };
  } catch {
    return { kind: "ghid", mode: "sectiuni", segments: [], sections: hits.slice(0, 1) };
  }
}

/** Primul pas, instant și fără AI: regulile verificate potrivite (pentru lege) și secțiunea din ghid. */
export function quickHelp(q: string): { legal: boolean; rules: VerifiedRule[]; sections: GuideSection[] } {
  const question = q.trim().slice(0, 500);
  const legal = isLegal(question);
  return { legal, rules: legal ? verifiedRulesFor(question) : [], sections: retrieveGuide(question).slice(0, 1) };
}
