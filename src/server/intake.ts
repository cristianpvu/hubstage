import { z } from "zod";
import { aiAvailable, structured, type Attachment } from "./ai.ts";
import { parseCurrency } from "../money.ts";

// „Pornește de la orice”: un email, un mesaj, un brief, un afiș sau un contract devine o ciornă de eveniment.
// Fiecare câmp găsit vine cu bucata de text din care l-am luat; ce nu găsim rămâne gol (nu ghicim).
// Întâi citirea deterministă (regex, fără rețea); AI-ul (prin ai.ts), când e disponibil, completează doar golurile
// și doar cu un citat care apare literal în text.

export type Found<T> = { value: T; from: string; by: "text" | "ai" };
export type IntakeCategory = { name: string; price: number; currency: string; capacity?: number; from: string };
export type Intake = {
  name?: Found<string>; date?: Found<string>; time?: Found<string>; venue?: Found<string>; city?: Found<string>;
  country?: Found<string>; capacity?: Found<number>; kind?: Found<string>; currency?: Found<string>;
  organizer?: Found<string>; cui?: Found<string>; free?: Found<boolean>; outdoor?: Found<boolean>;
  categories: IntakeCategory[]; platforms: Found<string>[]; artists: Found<string>[];
  ai: "folosit" | "indisponibil" | "nefolosit";
};

/** Tipurile de eveniment din baza de date (events.kind); regulile legale folosesc aceleași valori în applies_when. */
export const KINDS = ["concert", "festival", "teatru", "film", "conferinta", "sport"] as const;

const MONTHS: Record<string, number> = {
  ian: 1, ianuarie: 1, jan: 1, january: 1, feb: 2, februarie: 2, february: 2, mar: 3, martie: 3, march: 3, apr: 4, aprilie: 4, april: 4,
  mai: 5, may: 5, iun: 6, iunie: 6, jun: 6, june: 6, iul: 7, iulie: 7, jul: 7, july: 7, aug: 8, august: 8, sep: 9, sept: 9, septembrie: 9,
  september: 9, oct: 10, octombrie: 10, october: 10, noi: 11, nov: 11, noiembrie: 11, november: 11, dec: 12, decembrie: 12, december: 12,
};

// Orașe uzuale (RO + capitale apropiate), ca indiciu; orice alt oraș îl completează organizatorul sau AI-ul.
const CITIES: [string, string][] = [
  ["București", "RO"], ["Bucuresti", "RO"], ["Cluj-Napoca", "RO"], ["Cluj", "RO"], ["Timișoara", "RO"], ["Timisoara", "RO"], ["Iași", "RO"], ["Iasi", "RO"],
  ["Brașov", "RO"], ["Brasov", "RO"], ["Constanța", "RO"], ["Constanta", "RO"], ["Craiova", "RO"], ["Sibiu", "RO"], ["Oradea", "RO"], ["Ploiești", "RO"],
  ["Galați", "RO"], ["Arad", "RO"], ["Pitești", "RO"], ["Bacău", "RO"], ["Suceava", "RO"], ["Mamaia", "RO"], ["Costinești", "RO"], ["Bonțida", "RO"],
  ["Sinaia", "RO"], ["Târgu Mureș", "RO"], ["Baia Mare", "RO"], ["Chișinău", "MD"], ["Chisinau", "MD"], ["Budapest", "HU"], ["Budapesta", "HU"],
  ["Sofia", "BG"], ["Belgrade", "RS"], ["Belgrad", "RS"], ["Vienna", "AT"], ["Viena", "AT"], ["Berlin", "DE"], ["London", "GB"], ["Londra", "GB"],
  ["Warsaw", "PL"], ["Varșovia", "PL"], ["Prague", "CZ"], ["Praga", "CZ"], ["Paris", "FR"], ["Madrid", "ES"], ["Barcelona", "ES"], ["Milano", "IT"], ["Rome", "IT"],
];

const KIND_WORDS: [RegExp, string][] = [
  [/\bfestival/i, "festival"], [/\b(stand[- ]?up|comedy)\b/i, "teatru"], [/\b(teatru|spectacol de teatru|theatre|theater|piesa|piesă)(?![\p{L}])/iu, "teatru"],
  [/\b(conferin[țt][ăa]|conference|summit|workshop)(?![\p{L}])/iu, "conferinta"], [/\b(meci|match|maraton|marathon|turneu sportiv|sport)\b/i, "sport"],
  [/\b(club|party|petrecere|dj set|rave)\b/i, "concert"], [/\b(film|proiec[țt]ie|screening|cinema)(?![\p{L}])/iu, "film"],
  [/\b(concert|recital|live|turneu|tour|show)\b/i, "concert"],
];

const pad = (n: number) => String(n).padStart(2, "0");
const snippet = (text: string, i: number, len: number) => text.slice(Math.max(0, i - 20), Math.min(text.length, i + len + 20)).replace(/\s+/g, " ").trim();
const num = (s: string) => Number(s.replace(/[.\s](?=\d{3}\b)/g, "").replace(",", "."));

/** Data și ora: 26.06.2027, 26/06/2027, 2027-06-26, 26 iunie 2027, June 26, 2027, 26 Jun 2027; ora 19:30 / 7pm. */
export function findDate(text: string, now = new Date()): { date?: Found<string>; time?: Found<string> } {
  const out: { date?: Found<string>; time?: Found<string> } = {};
  const ok = (y: number, m: number, d: number) => m >= 1 && m <= 12 && d >= 1 && d <= 31 && y >= 2000 && y <= 2100;
  const year = (y?: string) => (y ? (y.length === 2 ? 2000 + Number(y) : Number(y)) : now.getFullYear());
  const tries: [RegExp, (m: RegExpExecArray) => [number, number, number] | null][] = [
    [/\b(20\d{2})-(\d{1,2})-(\d{1,2})\b/, (m) => [Number(m[1]), Number(m[2]), Number(m[3])]],
    [/\b(\d{1,2})[./](\d{1,2})[./](20\d{2}|\d{2})\b/, (m) => [year(m[3]), Number(m[2]), Number(m[1])]],
    [/\b(\d{1,2})(?:\s*[-–]\s*\d{1,2})?\s+([a-zăîâșț]{3,10})\.?,?\s*(20\d{2})?\b/i, (m) => (MONTHS[m[2].toLowerCase()] ? [year(m[3]), MONTHS[m[2].toLowerCase()], Number(m[1])] : null)],
    [/\b([a-z]{3,9})\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s*(20\d{2})?\b/i, (m) => (MONTHS[m[1].toLowerCase()] ? [year(m[3]), MONTHS[m[1].toLowerCase()], Number(m[2])] : null)],
  ];
  for (const [re, f] of tries) {
    const m = re.exec(text);
    const v = m && f(m);
    if (m && v && ok(...v)) {
      let [y, mo, d] = v;
      // fără an: data din trecut înseamnă anul viitor
      if (!/20\d{2}|\d[./]\d{2}\b/.test(m[0]) && new Date(Date.UTC(y, mo - 1, d)) < now) y++;
      out.date = { value: `${y}-${pad(mo)}-${pad(d)}`, from: snippet(text, m.index, m[0].length), by: "text" };
      break;
    }
  }
  const t = /\b(?:ora|de la|la|at|from|start|doors|acces|începe la|incepe la)?\s*([01]?\d|2[0-3])[:.h]([0-5]\d)\b/i.exec(text.replace(/\b\d{1,2}[./]\d{1,2}[./]\d{2,4}\b/g, (s) => " ".repeat(s.length)));
  const pm = /\b(1[0-2]|[1-9])\s*(am|pm)\b/i.exec(text);
  if (t) out.time = { value: `${pad(Number(t[1]))}:${t[2]}`, from: snippet(text, t.index, t[0].length), by: "text" };
  else if (pm) out.time = { value: `${pad((Number(pm[1]) % 12) + (pm[2].toLowerCase() === "pm" ? 12 : 0))}:00`, from: snippet(text, pm.index, pm[0].length), by: "text" };
  return out;
}

/** Prețuri cu monedă: „150 lei”, „Early bird: 120 RON”, „€45”, „45 EUR”, „$30”, „£25”, gratuit/intrare liberă. */
export function findPrices(text: string): { categories: IntakeCategory[]; currency?: Found<string>; free?: Found<boolean> } {
  const cats: IntakeCategory[] = [];
  const re = /(?:([A-ZĂÎÂȘȚa-zăîâșț][\wăîâșțĂÎÂȘȚ+ /-]{1,30}?)\s*[:\-–—=]\s*)?(?:(€|\$|£)\s*(\d{1,5}(?:[.,]\d{1,2})?)|(\d{1,3}(?:[. ]\d{3})*(?:[.,]\d{1,2})?|\d{1,5})\s*(lei|ron|eur|euro|usd|gbp|huf|pln|bgn|mdl|chf|czk|rsd)\b)/gi;
  let lastEnd = 0;
  for (let m: RegExpExecArray | null; (m = re.exec(text));) {
    const cur = parseCurrency(m[2] ?? m[5]) ?? "RON";
    const price = num(m[3] ?? m[4]);
    const start = m.index + (m[1] ? m[0].indexOf(m[1]) : 0);
    // Numele categoriei: textul dinaintea prețului, de la ultimul preț / sfârșit de propoziție încoace.
    const before = text.slice(Math.max(text.lastIndexOf("\n", start) + 1, lastEnd), m[1] ? start + m[1].length : m.index);
    lastEnd = m.index + m[0].length;
    if (!(price > 0) || price > 100000) continue;
    let name = (m[1] ?? before).split(/[.;,·|]|\s(?:și|si|and|sau|or)\s/i).pop()!.replace(/[:\-–—=]+\s*$/, "").trim();
    name = name.replace(/^(pre[țt](ul)?|price|bilet(e|ul)?|tickets?|intrarea?|de la|from)\b\s*/i, "").trim().slice(0, 30);
    if (/capacit|locuri|seats/i.test(name)) name = "";
    cats.push({ name: name || `Categoria ${cats.length + 1}`, price, currency: cur, from: snippet(text, m.index, m[0].length) });
  }
  const freeM = /\b(intrare (liber[ăa]|gratuit[ăa])|gratuit|free entry|free admission|entry free)(?![\p{L}])/iu.exec(text);
  const currency = cats[0] ? { value: cats[0].currency, from: cats[0].from, by: "text" as const } : undefined;
  return { categories: cats.slice(0, 12), currency, free: freeM && !cats.length ? { value: true, from: snippet(text, freeM.index, freeM[0].length), by: "text" } : undefined };
}

export function findCapacity(text: string): Found<number> | undefined {
  const m = /\b(?:capacitate(?:a)?|capacity|locuri|seats|participan[țt]i|max(?:im)?\.?)\s*(?:de|of|:)?\s*~?(\d{1,3}(?:[. ]\d{3})+|\d{2,6})\b|\b(\d{1,3}(?:[. ]\d{3})+|\d{2,6})\s*(?:de\s+)?(?:locuri|persoane|people|seats|spectatori|participan[țt]i)\b/i.exec(text);
  if (!m) return undefined;
  const v = num(m[1] ?? m[2]);
  return v > 0 ? { value: v, from: snippet(text, m.index, m[0].length), by: "text" } : undefined;
}

export function findPlatforms(text: string, catalog: { id: string; name: string }[]): Found<string>[] {
  const out: Found<string>[] = [];
  const bare = (s: string) => s.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "").replace(/[^a-z0-9]/g, "");
  const words = text.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "");
  for (const p of catalog) {
    const key = bare(p.name);
    if (key.length < 3) continue;
    const re = new RegExp(`\\b${key.split("").join("[\\s.-]?")}(?:\\.ro|\\.com)?\\b`, "i");
    const m = re.exec(words);
    if (m) out.push({ value: p.id, from: snippet(text, m.index, m[0].length), by: "text" });
  }
  return out;
}

export function findPlace(text: string): { city?: Found<string>; country?: Found<string>; venue?: Found<string> } {
  const out: { city?: Found<string>; country?: Found<string>; venue?: Found<string> } = {};
  for (const [c, cc] of CITIES) {
    const i = text.search(new RegExp(`\\b${c}\\b`, "i"));
    if (i >= 0) { out.city = { value: c, from: snippet(text, i, c.length), by: "text" }; out.country = { value: cc, from: snippet(text, i, c.length), by: "text" }; break; }
  }
  const v = /\b(?:loca[țt]ia|loca[țt]ie|locul|venue|sala|la sala|în sala|in sala|at)\s*:?\s+([A-ZĂÎÂȘȚ][\wăîâșțĂÎÂȘȚ.'&-]+(?:\s+[A-ZĂÎÂȘȚ0-9][\wăîâșțĂÎÂȘȚ.'&-]+){0,4})/.exec(text);
  if (v) out.venue = { value: v[1].replace(/[,.]$/, ""), from: snippet(text, v.index, v[0].length), by: "text" };
  // „… la Arenele Romane, București”: locul e grupul cu majuscule de după „la/pe/în”, urmat de virgulă și oraș.
  if (!out.venue && out.city) {
    const re = new RegExp(`\\b(?:la|pe|în|in|at)\\s+((?:[A-ZĂÎÂȘȚ][\\wăîâșțĂÎÂȘȚ.'&-]*\\s*){1,5}),\\s*${out.city.value}`, "u");
    const m = re.exec(text);
    if (m) out.venue = { value: m[1].trim(), from: snippet(text, m.index, m[0].length), by: "text" };
  }
  return out;
}

/** Citirea fără AI: tot ce se poate scoate sigur din text. */
export function extractDeterministic(text: string, catalog: { id: string; name: string }[], now = new Date()): Intake {
  const t = text.replace(/\r/g, "");
  const out: Intake = { categories: [], platforms: [], artists: [], ai: "nefolosit" };
  Object.assign(out, findDate(t, now));
  const pr = findPrices(t);
  out.categories = pr.categories;
  if (pr.currency) out.currency = pr.currency;
  if (pr.free) out.free = pr.free;
  const cap = findCapacity(t);
  if (cap) out.capacity = cap;
  out.platforms = findPlatforms(t, catalog);
  Object.assign(out, findPlace(t));
  for (const [re, k] of KIND_WORDS) { const m = re.exec(t); if (m) { out.kind = { value: k, from: snippet(t, m.index, m[0].length), by: "text" }; break; } }
  const cui = /\b(?:CUI|CIF|cod fiscal)\s*:?\s*(RO\s?)?(\d{2,10})\b/i.exec(t);
  if (cui) out.cui = { value: cui[2], from: snippet(t, cui.index, cui[0].length), by: "text" };
  const org = /\b((?:S\.?C\.?\s+)?[A-ZĂÎÂȘȚ][\wăîâșțĂÎÂȘȚ&.-]+(?:\s+[A-ZĂÎÂȘȚ][\wăîâșțĂÎÂȘȚ&.-]+){0,3}\s+(?:S\.?R\.?L\.?|S\.?A\.?|SRL|SA|PFA|ONG|Asocia[țt]ia\s+\w+|Funda[țt]ia\s+\w+|GmbH|Ltd|Kft|Sp\. z o\.o\.))(?=[\s,.;)]|$)/.exec(t);
  if (org) out.organizer = { value: org[1].trim(), from: snippet(t, org.index, org[0].length), by: "text" };
  if (/\b(open[- ]air|în aer liber|in aer liber|outdoor|plaj[ăa]|parc)\b/i.test(t)) {
    const m = /\b(open[- ]air|în aer liber|in aer liber|outdoor|plaj[ăa]|parc)\b/i.exec(t)!;
    out.outdoor = { value: true, from: snippet(t, m.index, m[0].length), by: "text" };
  }
  // Numele: subiectul unui email („Subject:” / „Subiect:”), sau primul rând scurt fără dată/preț.
  const subj = /^(?:subject|subiect|re|fwd?)\s*:\s*(.+)$/im.exec(t);
  const first = t.split("\n").map((l) => l.trim()).find((l) => l.length >= 3 && l.length <= 70 && !/^(from|to|de la|către|catre|date|data|cc)\s*:/i.test(l) && !/\d{1,2}[./]\d{1,2}|lei|eur|€|@/i.test(l));
  // „concertul Fluxus Live la …”: numele e grupul cu majuscule de după cuvântul care spune tipul evenimentului.
  const named = /\b(?:concertul|festivalul|spectacolul|evenimentul|show-ul|turneul|piesa|conferin[țt]a|gala|concert|festival)\s+(?:„|")?((?:[A-Z0-9ĂÎÂȘȚ][\wăîâșțĂÎÂȘȚ'&!.-]*\s?){1,6})/u.exec(t);
  const nm = subj?.[1].replace(/^(fwd?|re)\s*:\s*/i, "").trim() || named?.[1].trim().replace(/[.,]$/, "") || first;
  if (nm) out.name = { value: nm.slice(0, 80), from: nm.slice(0, 80), by: "text" };
  const art = /(?:^|[\s(])(?:[Aa]rti[șs]ti|[Ll]ine-?up|LINE-?UP|ARTI[ȘS]TI|[Ff]eaturing|feat\.|with)\s*:?\s+([A-ZĂÎÂȘȚ][^\n.]{2,140})/.exec(t);
  if (art) out.artists = art[1].split(/,|\s+și\s+|\s+si\s+|\s+and\s+|&/).map((s) => s.trim()).filter((s) => s.length > 1 && s.length < 40).slice(0, 12)
    .map((value) => ({ value, from: snippet(t, art.index, art[0].length), by: "text" as const }));
  return out;
}

const AiSchema = z.object({
  name: z.string().nullable(), date: z.string().nullable(), time: z.string().nullable(), venue: z.string().nullable(), city: z.string().nullable(),
  country: z.string().nullable(), capacity: z.number().nullable(), kind: z.enum(KINDS).nullable(), organizer: z.string().nullable(),
  categories: z.array(z.object({ name: z.string(), price: z.number(), currency: z.string() })), artists: z.array(z.string()),
  quotes: z.record(z.string(), z.string()),
});

/** Citirea completă: întâi textul (deterministă), apoi AI-ul pentru goluri, doar cu un citat găsit literal. */
export async function extractEvent(text: string, catalog: { id: string; name: string }[], files: Attachment[] = []): Promise<Intake> {
  const base = extractDeterministic(text, catalog);
  if (!aiAvailable()) return { ...base, ai: "indisponibil" };
  try {
    const r = await structured(
      "Extragi datele unui eveniment dintr-un email, brief, afiș sau contract. Răspunzi doar cu ce scrie explicit. Pentru fiecare câmp completat pui în quotes[câmp] bucata exactă de text din care l-ai luat. Ce nu scrie: null. Data ISO (AAAA-LL-ZZ), ora HH:MM, țara cod ISO cu două litere, moneda cod ISO.",
      text.trim() ? [{ title: "Textul primit", text }] : [], "Extrage datele evenimentului.", AiSchema, files,
    );
    if (!r) return base;
    const lit = (k: string) => { const q = r.quotes[k]; return q && (text.includes(q) || files.length) ? q : null; };
    const set = <K extends "name" | "date" | "time" | "venue" | "city" | "country" | "kind" | "organizer">(k: K, v: string | null) => {
      const q = lit(k);
      if (v && q && !base[k]) (base as Record<string, unknown>)[k] = { value: v, from: q, by: "ai" };
    };
    set("name", r.name); set("date", r.date && /^\d{4}-\d{2}-\d{2}$/.test(r.date) ? r.date : null); set("time", r.time && /^\d{2}:\d{2}$/.test(r.time) ? r.time : null);
    set("venue", r.venue); set("city", r.city); set("country", r.country?.toUpperCase().slice(0, 2) ?? null); set("kind", r.kind); set("organizer", r.organizer);
    if (!base.capacity && r.capacity && lit("capacity")) base.capacity = { value: r.capacity, from: lit("capacity")!, by: "ai" };
    if (!base.categories.length && r.categories.length) base.categories = r.categories.map((c) => ({ name: c.name, price: c.price, currency: parseCurrency(c.currency) ?? "RON", from: lit("categories") ?? "din document" }));
    if (!base.artists.length && r.artists.length) base.artists = r.artists.map((value) => ({ value, from: lit("artists") ?? "din document", by: "ai" as const }));
    return { ...base, ai: "folosit" };
  } catch {
    return { ...base, ai: "indisponibil" };
  }
}
