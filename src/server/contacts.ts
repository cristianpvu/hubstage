import { readFileSync } from "node:fs";
import path from "node:path";
import { z } from "zod";
import { getDb } from "./db.ts";
import { aiAvailable, aiPausedUntil, structured } from "./ai.ts";
import { politeFetch } from "./legal/portal-legislativ.ts";
import { containsQuote, htmlToText, normalize } from "./legal/text.ts";
import { recordChange } from "./legal/changes.ts";
import { t } from "../i18n.ts";
import { authorityName } from "../i18n-data.ts";

// Contactele instituțiilor (unde se depune un aviz ISU, o declarație UCMR-ADA, un decont de impozit pe spectacole),
// cu același principiu ca regulile: nimic scris de mână, totul citit de pe pagina oficială și verificat în cod.
//   1. citim paginile oficiale ale instituției (data/institutii/institutii.json) + legăturile lor despre depunere;
//   2. AI-ul spune care e adresa de depunere și pasajul care o arată;
//   3. codul acceptă doar dacă: pagina e pe domeniul oficial, pasajul apare literal pe pagină, emailul apare literal în
//      pasaj, iar pasajul vorbește despre depunere / transmitere. Altfel contactul rămâne „negăsit”, cu motivul.

export type Institution = {
  id: string; tip: string; nume: string; judete: string[]; localitati?: string[]; domeniu: string; pagini: string[]; scop: string; cauta: string;
  /** „pagina_contact”: competența instituției vine din lege (ex. direcția de taxe locale, Codul fiscal), deci adresa e
   *  emailul oficial de pe pagina ei de contact; se alege în cod, fără AI, după `prefera` (începutul adresei). */
  metoda?: "ai" | "pagina_contact"; prefera?: string[]; domenii_email?: string[];
  /** Adresă indicată de echipă: se acceptă doar dacă apare literal pe pagina oficială dată (domeniul instituției). */
  adresa_echipa?: { email: string; pagina: string };
};

const read = (f: string) => JSON.parse(readFileSync(path.resolve("data/institutii", f), "utf8"));
export const institutions = (): Institution[] => read("institutii.json").institutii;
export const countyOf = (city: string | null): string | null => (city ? read("localitati.json").localitati[city] ?? null : null);

const Found = z.object({
  gasit: z.boolean(),
  email: z.string().describe("adresa de email exactă; gol dacă nu există"),
  citat: z.string().describe("pasajul copiat exact de pe pagină care arată că la această adresă se depun / transmit documentele"),
  pagina: z.string().describe("URL-ul paginii pe care e pasajul, din lista dată"),
});

const DEPUNERE = /depun|transmit|trimi|înregistr|inregistr|registratur|avizar|autorizar|declara|cereri|solicit|documenta|corespondență|corespondenta/i;
const EMAIL = /^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/;

export async function pageText(url: string): Promise<{ text: string; links: { url: string; label: string }[] }> {
  const res = await politeFetch(url, {}, 30_000, 2);
  if (!res.ok) throw new Error(`HTTP ${res.status} la ${url}`);
  const html = (await res.text())
    // adresa doar în link („mailto:ada&#64;...”): o punem și în text, lângă eticheta linkului (entitățile se decodează mai jos)
    .replace(/<a\s[^>]*href="mailto:([^"?]+)[^"]*"[^>]*>([\s\S]*?)<\/a>/gi, (_m, addr: string, label: string) => ` ${label} ${addr} `)
    // Cloudflare ascunde adresele: data-cfemail = cheie + octeți XOR cu cheia
    .replace(/<[^>]*data-cfemail="([0-9a-f]+)"[^>]*>[\s\S]*?<\/[a-z]+>/gi, (_m, hex: string) => {
      const key = parseInt(hex.slice(0, 2), 16);
      return ` ${(hex.slice(2).match(/../g) ?? []).map((h) => String.fromCharCode(parseInt(h, 16) ^ key)).join("")} `;
    });
  const links = [...html.matchAll(/<a\s[^>]*href="([^"#]+)"[^>]*>([\s\S]*?)<\/a>/gi)]
    .map((m) => ({ url: new URL(m[1], url).toString(), label: htmlToText(m[2]).replace(/\s+/g, " ").trim() }));
  // emailurile ascunse anti-spam („[at]”) le aducem la forma normală, ca să le putem verifica literal
  return { text: normalize(htmlToText(html)).replace(/\s*\[\s*at\s*\]\s*/gi, "@").replace(/\s*\[\s*dot\s*\]\s*/gi, "."), links };
}

/** Verificarea în cod a unui contact propus. Exportată pentru teste. */
export function acceptContact(f: z.infer<typeof Found>, pages: Map<string, string>, domeniu: string): string | null {
  if (!f.gasit) return "pagina nu arată o adresă de depunere";
  if (!EMAIL.test(f.email)) return `„${f.email}” nu e o adresă de email validă`;
  let host: string;
  try { host = new URL(f.pagina).hostname; } catch { return "pagina indicată nu e un URL"; }
  if (!(host === domeniu || host.endsWith(`.${domeniu}`))) return `pagina ${host} nu e pe domeniul oficial ${domeniu}`;
  const text = pages.get(f.pagina);
  if (!text) return "pagina indicată nu e printre cele citite";
  if (!containsQuote(text, f.citat)) return "pasajul nu apare literal pe pagină";
  // Emailul trebuie să fie în pasaj sau foarte aproape de el pe aceeași pagină (ex. instrucțiunea într-un paragraf,
  // adresa în următorul): legătura dintre adresă și instrucțiunea de depunere rămâne dovedită pe pagina oficială.
  const hay = normalize(text).toLowerCase().replace(/\s+/g, " ");
  const qPos = hay.indexOf(normalize(f.citat).toLowerCase().replace(/\s+/g, " ").slice(0, 60));
  const eMail = f.email.toLowerCase();
  const inQuote = normalize(f.citat).toLowerCase().includes(eMail);
  if (!inQuote) {
    if (!hay.includes(eMail)) return "emailul nu apare pe pagină";
    const near = [...hay.matchAll(new RegExp(eMail.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "g"))].some((m) => Math.abs(m.index! - qPos) <= 600 + f.citat.length);
    if (!near) return "emailul nu e lângă pasajul despre depunere";
  }
  // Cuvintele despre depunere se caută în pasaj fără adrese de email („registratura@...” nu e o instrucțiune).
  if (!DEPUNERE.test(f.citat.replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, " "))) return "pasajul nu vorbește despre depunere sau transmitere";
  return null;
}

export async function refreshContact(inst: Institution): Promise<{ id: string; status: string; email?: string; detail: string }> {
  const db = getDb();
  const save = (status: string, detail: string, f?: z.infer<typeof Found>) => {
    db.prepare(`INSERT OR REPLACE INTO institution_contacts (institution_id, scop, email, page_url, quote, status, detail, checked_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, datetime('now'))`)
      .run(inst.id, inst.scop, status === "verificat" ? f!.email : null, f?.pagina ?? null, status === "verificat" ? f!.citat : null, status, detail);
    return { id: inst.id, status, email: status === "verificat" ? f!.email : undefined, detail };
  };
  if (inst.adresa_echipa) {
    const { email, pagina } = inst.adresa_echipa;
    const host = new URL(pagina).hostname;
    if (!(host === inst.domeniu || host.endsWith(`.${inst.domeniu}`))) return save("negasit", `pagina ${host} nu e pe domeniul oficial ${inst.domeniu}`);
    let text: string;
    try { text = (await pageText(pagina)).text; } catch (e) { return save("eroare", e instanceof Error ? e.message : String(e)); }
    const at = text.toLowerCase().indexOf(email.toLowerCase());
    if (at < 0) return save("negasit", `adresa indicată de echipă (${email}) nu mai apare pe ${pagina}`);
    const citat = text.slice(Math.max(0, at - 120), at + email.length + 40).trim();
    return save("verificat", `indicată de echipă, regăsită literal pe ${pagina}`, { gasit: true, email: email.toLowerCase(), pagina, citat } as z.infer<typeof Found>);
  }
  if (inst.metoda !== "pagina_contact" && !aiAvailable()) return save("eroare", "AI oprit");

  const pages = new Map<string, string>();
  try {
    for (const u of inst.pagini) {
      const p = await pageText(u);
      pages.set(u, p.text.slice(0, 30_000));
      // un nivel de legături de pe același domeniu, despre depunere (ex. „Depunere online a documentațiilor”)
      for (const l of p.links.filter((l) => new URL(l.url).hostname.endsWith(inst.domeniu) && /depun|electronic|online|contact|registratur|formular|avizare|autorizare|documenta|cereri|digitaliz/i.test(`${l.label} ${new URL(l.url).pathname}`) && l.url !== u).slice(0, 8)) {
        if (pages.has(l.url)) continue;
        try { pages.set(l.url, (await pageText(l.url)).text.slice(0, 30_000)); } catch { /* o legătură moartă nu oprește restul */ }
      }
    }
  } catch (e) {
    return save("eroare", e instanceof Error ? e.message : String(e));
  }

  if (inst.metoda === "pagina_contact") {
    // Fără AI: adresa trebuie să fie scrisă literal pe pagina oficială, pe domeniul instituției (sau al administrației ei).
    const domains = [inst.domeniu, ...(inst.domenii_email ?? [])];
    const found: { email: string; pagina: string; citat: string; rank: number }[] = [];
    for (const [url, text] of pages) {
      if (!domains.some((d) => new URL(url).hostname === d || new URL(url).hostname.endsWith(`.${d}`))) continue;
      for (const m of text.matchAll(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g)) {
        const email = m[0].toLowerCase();
        if (!domains.some((d) => email.endsWith(`@${d}`) || email.endsWith(`.${d}`))) continue;
        const local = email.split("@")[0];
        const rank = (inst.prefera ?? []).findIndex((p) => local.startsWith(p));
        if (rank < 0) continue;
        found.push({ email, pagina: url, citat: text.slice(Math.max(0, m.index! - 120), m.index! + email.length + 40).trim(), rank });
      }
    }
    found.sort((a, b) => a.rank - b.rank);
    const best = found[0];
    if (!best) return save("negasit", "pagina oficială de contact nu are o adresă de registratură / persoane juridice");
    const prev = db.prepare("SELECT email FROM institution_contacts WHERE institution_id = ? AND scop = ?").get(inst.id, inst.scop) as { email: string | null } | undefined;
    const r = save("verificat", `adresa oficială a instituției competente, de pe ${best.pagina}`, { gasit: true, email: best.email, pagina: best.pagina, citat: best.citat } as z.infer<typeof Found>);
    if (prev?.email && prev.email !== best.email) recordChange("text_schimbat", `${inst.nume}: adresa s-a schimbat (${prev.email} → ${best.email}), conform paginii oficiale.`);
    return r;
  }

  let f;
  try {
    f = await structured(
    "Citești pagini oficiale ale unei instituții publice din România și găsești adresa de email indicată pentru un anumit scop. " +
      "Copiezi exact pasajul de pe pagină în care apare adresa. Nu deduci adrese; dacă paginile nu o indică explicit, gasit=false.",
    [...pages].map(([url, text]) => ({ title: url, text })),
    `Instituția: ${inst.nume}. Caut: ${inst.cauta}.`,
    Found,
  );
  } catch (e) {
    return save("eroare", e instanceof Error ? e.message : String(e));
  }
  if (!f) return save("eroare", "răspuns fără structura cerută");
  const why = acceptContact(f, pages, inst.domeniu);
  if (why) return save("negasit", why, f);

  const prev = db.prepare("SELECT email FROM institution_contacts WHERE institution_id = ? AND scop = ?").get(inst.id, inst.scop) as { email: string | null } | undefined;
  const r = save("verificat", `de pe ${f.pagina}`, f);
  if (prev?.email && prev.email !== f.email) recordChange("text_schimbat", `${inst.nume}: adresa de depunere s-a schimbat (${prev.email} → ${f.email}), conform paginii oficiale.`);
  return r;
}

export async function refreshContacts(ids?: string[]) {
  const out = [];
  for (const inst of institutions().filter((i) => !ids?.length || ids.includes(i.id))) {
    out.push(await refreshContact(inst));
    // Abonamentul AI și-a atins limita: ne oprim aici, restul se reia la următorul ciclu (nu ardem cereri degeaba).
    if (aiPausedUntil()) break;
  }
  return out;
}

/** Contactul verificat al instituției competente pentru un tip, într-un județ / localitate. */
export function contactFor(tip: string, county: string | null, locality?: string | null) {
  const db = getDb();
  const inst = institutions().find((i) => i.tip === tip && (i.judete.includes("*") || (county && i.judete.includes(county))) && (!i.localitati || (locality && i.localitati.includes(locality))));
  if (!inst) return { inst: null, contact: null, gap: t("adresa instituției competente: o completăm noi, nu ai nimic de făcut", "the competent institution's address: we'll fill it in, nothing for you to do") };
  const contact = db.prepare("SELECT * FROM institution_contacts WHERE institution_id = ? AND scop = ?").get(inst.id, inst.scop) as
    { email: string | null; page_url: string | null; quote: string | null; status: string; detail: string } | undefined;
  if (!contact || contact.status !== "verificat") return { inst, contact: null, gap: t(`adresa ${inst.nume}: o completăm noi din pagina ei oficială, nu ai nimic de făcut`, `the address of ${authorityName(inst.nume)}: we'll fill it in from its official page, nothing for you to do`) };
  return { inst, contact, gap: null };
}
