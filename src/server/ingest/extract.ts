import { readFile, readdir } from "node:fs/promises";
import path from "node:path";
import ExcelJS from "exceljs";
import { z } from "zod";
import { getDb, json, tx } from "../db.ts";
import { aiAvailable, structured, type Attachment, type Doc } from "../ai.ts";
import { htmlToText } from "../legal/text.ts";
import type { EventRow } from "../events.ts";
import type { Extraction, EventMeta } from "../calc/sales.ts";
import { BASE, parseCurrency, unit } from "../../money.ts";
import { both, t, withLang } from "../../i18n.ts";
import { lei2, num1 } from "../../components/format.ts";

// Extragerea rândurilor de vânzare dintr-un raport de platformă (PDF, Excel/CSV, captură, link public).
//
// Împărțirea muncii:
//   - AI-ul citește documentul și spune ce scrie în el (categorii, prețuri, bilete, valori, comision), plus rândurile
//     de text pe care se sprijină. Nu calculează nimic și nu decide nimic.
//   - Codul verifică determinist ce a citit: preț × bilete = valoare, suma rândurilor = totalul din raport, categoria
//     există în eveniment la prețul acela, comisionul reținut = cel din contract, evenimentul e cel bun.
//   - Dacă totul se potrivește, raportul se confirmă singur și intră în calcule. Organizatorul e întrebat doar ce
//     numai el poate ști (o categorie ambiguă, un eveniment care nu pare al lui, totaluri care nu bat).
//   - Un comision reținut diferit de contract NU blochează raportul: e o constatare, care apare în Decont.
//   - Un raport cumulat (de la începutul vânzării) înlocuiește rapoartele anterioare de la aceeași platformă.

const Line = z.object({
  categorie_raport: z.string().describe("numele categoriei exact cum apare în raport"),
  categorie_eveniment: z.string().describe("categoria evenimentului care îi corespunde, din lista dată; gol dacă nu e clar"),
  pret_unitar: z.number().describe("prețul unui bilet, cum apare în raport (în moneda raportului)"),
  bilete: z.number().int(),
  valoare_bruta: z.number().describe("valoarea brută a rândului, cum apare în raport"),
  comision: z.number().nullable().describe("comisionul reținut pe rând, dacă raportul îl dă pe rând; altfel null"),
  data: z.string().describe("data vânzării dacă e pe rând (zz.ll.aaaa); altfel gol"),
  moneda: z.string().describe("moneda rândului doar dacă diferă de moneda raportului (ex. EUR); altfel gol"),
});

const ReportRead = z.object({
  platforma: z.string().describe("platforma care a emis raportul, cum reiese din document"),
  eveniment: z.string().describe("numele evenimentului cum apare în raport"),
  perioada: z.string().describe('perioada raportului, ex. "13.12.2026 – 14.12.2026"; gol dacă lipsește'),
  cumulativ: z.boolean().describe("true dacă raportul dă totalul de la începutul vânzării, nu doar o perioadă"),
  moneda: z.string().describe('moneda sumelor din raport, exact cum apare ("lei", "RON", "EUR", "€", "USD"...); gol dacă nu scrie nicăieri'),
  linii: z.array(Line),
  total_bilete: z.number().int().nullable().describe("totalul de bilete scris în raport; null dacă nu apare"),
  total_brut: z.number().nullable().describe("totalul brut scris în raport; null dacă nu apare"),
  total_comision: z.number().nullable().describe("comisionul total scris în raport; null dacă nu apare"),
  text_sursa: z.array(z.string()).describe("rândurile din document pe care te bazezi (antet, rânduri de categorii, totaluri), copiate exact"),
  observatii: z.string().describe("ce e ilizibil, ambiguu sau ciudat; gol dacă nimic"),
});
type ReportRead = z.infer<typeof ReportRead>;

const SYSTEM =
  "Citești rapoarte de vânzări de bilete trimise de platforme de ticketing din România. Transcrii ce scrie în document, " +
  "fără să calculezi, să rotunjești sau să completezi valori care nu apar. Dacă un număr e ilizibil sau lipsește, " +
  "folosește null sau gol și spune în observații. Potrivești categoriile raportului cu categoriile evenimentului doar " +
  "când e evident (același nume sau o variantă clară a lui, la același preț); altfel lași categoria evenimentului goală.";

const IMAGE: Record<string, Attachment["media_type"]> = { png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", webp: "image/webp" };

type ReportRow = { id: number; event_id: string; platform_id: string; source_kind: string; file_path: string | null; extraction: string | null };

/** Ce primește AI-ul: textul (Excel/CSV/link) sau fișierul așa cum e (PDF/imagine). */
async function loadInput(r: ReportRow, stored: string | undefined): Promise<{ docs: Doc[]; files: Attachment[] }> {
  if (r.source_kind === "link") {
    const res = await fetch(String(r.file_path), { signal: AbortSignal.timeout(30_000) });
    if (!res.ok) throw new Error(`linkul a răspuns HTTP ${res.status}`);
    return { docs: [{ title: "Pagina raportului", text: htmlToText(await res.text()).slice(0, 200_000) }], files: [] };
  }
  const file = await findStored(r, stored);
  const ext = file.split(".").pop()!.toLowerCase();
  const buf = await readFile(file);
  if (ext === "csv") return { docs: [{ title: path.basename(file), text: buf.toString("utf8") }], files: [] };
  if (ext === "xlsx") {
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buf as unknown as ArrayBuffer);
    const sheets = wb.worksheets.map((ws) => {
      const rows: string[] = [];
      ws.eachRow((row) => rows.push((row.values as unknown[]).slice(1).map((v) => cell(v)).join(" ; ")));
      return `Foaia „${ws.name}”:\n${rows.join("\n")}`;
    });
    return { docs: [{ title: path.basename(file), text: sheets.join("\n\n") }], files: [] };
  }
  if (ext === "xls") throw new Error("formatul .xls vechi nu e citit încă; salvează raportul ca .xlsx sau .csv");
  if (ext === "pdf") return { docs: [], files: [{ name: path.basename(file), media_type: "application/pdf", data: buf.toString("base64") }] };
  if (IMAGE[ext]) return { docs: [], files: [{ name: path.basename(file), media_type: IMAGE[ext], data: buf.toString("base64") }] };
  throw new Error(`fișierele .${ext} nu sunt citite încă (PDF, XLSX, CSV, PNG, JPG)`);
}

function cell(v: unknown): string {
  if (v == null) return "";
  if (typeof v === "object" && v !== null && "result" in v) return String((v as { result: unknown }).result); // formule
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  return String(v);
}

async function findStored(r: ReportRow, stored: string | undefined): Promise<string> {
  const dir = path.join(process.cwd(), "data", "uploads", r.event_id.replace(/[^a-z0-9-]/gi, ""));
  if (stored) return path.join(dir, path.basename(stored));
  // Rapoartele încărcate înainte de câmpul `stored`: cel mai recent fișier cu același nume.
  const name = r.file_path ?? "";
  const match = (await readdir(dir)).filter((f) => f.endsWith(`-${name}`)).sort().at(-1);
  if (!match) throw new Error("fișierul raportului nu mai e pe disc");
  return path.join(dir, match);
}

export const normName = (s: string) => norm(s);
const norm = (s: string) => s.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
const near = (a: number, b: number, tol = 0.5) => Math.abs(a - b) <= tol;
const pct = (n: number) => `${num1(Math.round(n * 100) / 100)}%`;
const amt = (n: number, cur: string) => `${lei2(n)} ${unit(cur)}`;

// Potrivirea numelui de categorie: AI-ul poate pune „LOJA/BALC” la „Balcon” doar pentru că prețul se potrivește.
// Acceptăm potrivirea doar dacă FIECARE variantă din numele din raport (separate prin „/”) corespunde categoriei:
// cuvintele generice (cat, categorie...) se ignoră, cifrele romane devin arabe, iar un cuvânt se potrivește prin
// egalitate, prefix (min. 3 litere) sau o literă diferență (Balkon / Balcon).
const GENERIC = new Set(["cat", "categ", "categoria", "categorie", "kategorie", "category", "preiskategorie", "pret", "loc", "locuri"]);
const ROMAN: Record<string, string> = { i: "1", ii: "2", iii: "3", iv: "4", v: "5", vi: "6", vii: "7", viii: "8", ix: "9", x: "10" };
const tokens = (s: string) => norm(s).split(" ").filter(Boolean).map((w) => ROMAN[w] ?? w).filter((w) => !GENERIC.has(w));
function lev1(a: string, b: string): boolean {
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0, j = 0, edits = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) { i++; j++; continue; }
    if (++edits > 1) return false;
    if (a.length > b.length) i++; else if (b.length > a.length) j++; else { i++; j++; }
  }
  return edits + (a.length - i) + (b.length - j) <= 1;
}
const wordMatches = (w: string, c: string) => w === c || (w.length >= 3 && c.startsWith(w)) || (c.length >= 3 && w.startsWith(c)) || (w.length >= 5 && lev1(w, c));
export function nameMatches(raw: string, category: string): boolean {
  const cat = tokens(category);
  const alts = raw.split("/").map(tokens).filter((a) => a.length);
  return alts.length > 0 && alts.every((alt) => alt.every((w) => cat.some((c) => wordMatches(w, c))));
}

export type CheckedLine = {
  category: string; rawCategory: string; unit_price: number; tickets: number; gross: number; currency: string;
  commission: number | null; sold_on: string | null; uncertain: string[];
};

/**
 * Toate numerele dintr-un text, citite în ambele formate (românesc „1.234,50” și englezesc „1,234.50”), ca să putem
 * verifica în cod că o cifră transcrisă de AI apare chiar în fișier.
 */
export function numbersInText(s: string): number[] {
  const out: number[] = [];
  for (const m of s.match(/\d[\d.,]*/g) ?? []) {
    const t = m.replace(/[.,]$/, "");
    const ro = Number(t.replace(/\./g, "").replace(",", "."));
    const en = Number(t.replace(/,/g, ""));
    if (Number.isFinite(ro)) out.push(ro);
    if (Number.isFinite(en)) out.push(en);
  }
  return out;
}

/** Verificările deterministe peste ce a citit AI-ul. Exportată pentru teste. `sourceText`: textul exact al fișierului (Excel/CSV/link). */
export function check(read: ReportRead, event: Pick<EventRow, "name">, meta: EventMeta, platformId: string, platformName: string, sourceText?: string) {
  const cats = meta.categories ?? [];
  const fields: NonNullable<Extraction["fields"]> = [];
  // Moneda: cea scrisă în raport; dacă raportul nu o scrie, moneda în care virează platforma (contractul), altfel a
  // evenimentului. O monedă scrisă dar necunoscută nu se ghicește: blochează confirmarea.
  const evCur = meta.currency ?? BASE;
  const expectedCur = meta.contracts?.[platformId]?.moneda ?? evCur;
  const stated = read.moneda?.trim() ?? "";
  const repCur = stated ? parseCurrency(stated) : expectedCur;
  fields.push({
    key: "moneda",
    label: t("Monedă", "Currency"),
    value: !stated
      ? t(`${unit(expectedCur)} (raportul nu scrie moneda; e cea a ${meta.contracts?.[platformId]?.moneda ? "contractului cu platforma" : "evenimentului"})`,
          `${unit(expectedCur)} (the report doesn't state a currency; using the ${meta.contracts?.[platformId]?.moneda ? "platform contract's" : "event's"})`)
      : repCur ? `${unit(repCur)}${repCur !== evCur ? t(` · evenimentul e în ${unit(evCur)}, convertim la cursul BNR`, ` · the event is in ${unit(evCur)}; converted at the BNR rate`) : ""}`
      : t(`„${stated}” nu e o monedă cunoscută`, `“${stated}” is not a known currency`),
    sure: repCur != null,
  });
  const lines: CheckedLine[] = read.linii.map((l) => {
    const uncertain: string[] = [];
    const cur = (l.moneda?.trim() ? parseCurrency(l.moneda) : null) ?? repCur ?? expectedCur;
    const alias = meta.aliases?.[norm(l.categorie_raport)];
    const cat = cats.find((c) => c.name === (alias ?? l.categorie_eveniment));
    if (!cat || (!alias && !nameMatches(l.categorie_raport, cat.name))) uncertain.push("category");
    // Prețul categoriei e în moneda evenimentului: se compară doar când rândul e în aceeași monedă (un preț în altă
    // monedă nu se poate verifica fără să presupunem un curs; potrivirea se face atunci doar după nume).
    else if (cur === evCur && !near(cat.price, l.pret_unitar, 0.01)) uncertain.push("category", "unit_price");
    if (!near(l.pret_unitar * l.bilete, l.valoare_bruta)) uncertain.push("gross");
    return {
      category: cat?.name ?? l.categorie_raport, rawCategory: l.categorie_raport, unit_price: l.pret_unitar, tickets: l.bilete, currency: cur,
      gross: l.valoare_bruta, commission: l.comision, sold_on: toIso(l.data) ?? toIso(read.perioada.split(/[–-]/).at(-1) ?? ""), uncertain,
    };
  });

  const cur = repCur ?? expectedCur;
  const sumT = lines.reduce((a, l) => a + l.tickets, 0);
  const sumG = Math.round(lines.reduce((a, l) => a + l.gross, 0) * 100) / 100;

  // Evenimentul și platforma
  const evOk = norm(read.eveniment).includes(norm(event.name)) || norm(event.name).includes(norm(read.eveniment));
  fields.push({ key: "eveniment", label: t("Eveniment", "Event"), value: read.eveniment || t("nu apare", "not shown"), sure: evOk && !!read.eveniment });
  const plOk = norm(read.platforma).includes(norm(platformName)) || norm(platformName).includes(norm(read.platforma));
  fields.push({ key: "platforma", label: t("Platformă", "Platform"), value: read.platforma ? `${read.platforma}${plOk ? "" : t(` (ai ales ${platformName})`, ` (you chose ${platformName})`)}` : t("nu reiese", "unclear"), sure: plOk });
  fields.push({
    key: "perioada", label: t("Perioadă", "Period"),
    value: `${read.perioada || t("nu apare", "not shown")}${read.cumulativ ? t(" · cumulat de la începutul vânzării; înlocuiește rapoartele anterioare de la platformă", " · cumulative since sales opened; replaces this platform's earlier reports") : ""}`,
    sure: true,
  });

  // Totalurile: suma rândurilor trebuie să dea totalul scris în raport
  const totOk = (read.total_bilete == null || read.total_bilete === sumT) && (read.total_brut == null || near(read.total_brut, sumG));
  fields.push({
    key: "total",
    label: t("Total", "Total"),
    value: `${sumT} ${t("bilete", "tickets")} · ${amt(sumG, cur)}${read.total_bilete == null && read.total_brut == null
      ? t(" · raportul nu are total; e suma rândurilor", " · the report has no total; this is the sum of its rows")
      : totOk ? "" : t(` (raportul scrie ${read.total_bilete ?? "?"} bilete · ${read.total_brut != null ? amt(read.total_brut, cur) : "?"})`, ` (the report says ${read.total_bilete ?? "?"} tickets · ${read.total_brut != null ? amt(read.total_brut, cur) : "?"})`)}`,
    sure: totOk,
  });

  // Comisionul: dacă raportul îl dă doar total, îl împărțim pe rânduri proporțional cu valoarea (marcat ca atare)
  const lineCom = lines.every((l) => l.commission != null) ? lines.reduce((a, l) => a + (l.commission ?? 0), 0) : null;
  const totalCom = read.total_comision ?? lineCom;
  if (totalCom != null && lineCom == null && sumG > 0) {
    for (const l of lines) l.commission = Math.round((totalCom * l.gross / sumG) * 100) / 100;
  }
  const contract = meta.contracts?.[platformId];
  if (totalCom != null && sumG > 0) {
    const rate = (totalCom / sumG) * 100;
    const ok = !contract || Math.abs(rate - contract.procent) <= 0.05;
    fields.push({
      key: "comision",
      label: t("Comision", "Commission"),
      value: `${amt(totalCom, cur)} (${pct(rate)})${contract
        ? (ok ? t(" · ca în contract", " · as in the contract") : t(` · contractul spune ${pct(contract.procent)}: ${amt(totalCom - (sumG * contract.procent) / 100, cur)} în plus`, ` · the contract says ${pct(contract.procent)}: ${amt(totalCom - (sumG * contract.procent) / 100, cur)} too much`))
        : t(" · fără contract în eveniment", " · no contract on the event")}`,
      // E citit sigur; dacă diferă de contract, e o constatare pentru Decont, nu o nesiguranță a citirii.
      sure: true,
    });
  } else {
    fields.push({ key: "comision", label: t("Comision", "Commission"), value: t("nu apare în raport", "not in the report"), sure: true });
  }

  // Categoriile neclare: o singură alegere pe raport (UI-ul o aplică rândurilor marcate „category”)
  const unclear = lines.filter((l) => l.uncertain.includes("category"));
  if (unclear.length) {
    const priced = cats.filter((c) => unclear.some((l) => l.currency === evCur && near(c.price, l.unit_price, 0.01)));
    fields.push({
      key: "categorie",
      label: t(`Categoria „${unclear.map((l) => l.rawCategory).join("”, „")}”`, `Category “${unclear.map((l) => l.rawCategory).join("”, “")}”`),
      raw: unclear.map((l) => l.rawCategory).join(", "),
      value: unclear.map((l) => `${l.tickets} × ${l.unit_price} ${unit(l.currency)}`).join(", "),
      sure: false,
      options: (priced.length ? priced : cats).map((c) => c.name),
    });
  }
  for (const l of lines.filter((l) => l.uncertain.includes("gross"))) {
    fields.push({ key: "valoare", label: t(`Valoare ${l.rawCategory}`, `Amount ${l.rawCategory}`), value: t(`${l.tickets} × ${l.unit_price} = ${amt(l.tickets * l.unit_price, l.currency)}, raportul scrie ${amt(l.gross, l.currency)}`, `${l.tickets} × ${l.unit_price} = ${amt(l.tickets * l.unit_price, l.currency)}, the report says ${amt(l.gross, l.currency)}`), sure: false });
  }

  // Când avem textul exact al fișierului, fiecare cifră citită trebuie să apară în el (nu doar să se adune).
  if (sourceText) {
    const present = numbersInText(sourceText);
    const has = (n: number | null) => n == null || present.some((p) => Math.abs(p - n) < 0.005);
    const absent = [
      ...read.linii.flatMap((l) => [l.pret_unitar, l.bilete, l.valoare_bruta, l.comision].filter((n) => !has(n))),
      ...[read.total_bilete, read.total_brut, read.total_comision].filter((n) => !has(n)),
    ];
    fields.push({
      key: "cifre", label: t("Cifrele din fișier", "Figures in the file"),
      value: absent.length ? t(`nu apar în fișier: ${[...new Set(absent)].join(", ")}`, `not found in the file: ${[...new Set(absent)].join(", ")}`) : t("toate cifrele citite apar exact în fișier", "every figure read appears exactly in the file"),
      sure: absent.length === 0,
    });
  }

  const unsure = fields.filter((f) => !f.sure).length + lines.filter((l) => l.uncertain.length).length;
  // Blochează confirmarea automată doar ce trebuie decis de organizator.
  const blocking = fields.filter((f) => !f.sure).map((f) => f.label);
  // Ce n-a ieșit, în afară de o categorie nouă (pe care o alege organizatorul): o citire probabil greșită.
  const misread = fields.some((f) => !f.sure && f.key !== "categorie");
  return { lines, fields, sumT, sumG, confidence: Math.max(30, 100 - unsure * 8), blocking, misread };
}

/**
 * Aceleași verificări, cu textele câmpurilor în ambele limbi (se salvează cu raportul; pagina îl arată în limba celui
 * care o deschide). Logica folosește cheile câmpurilor, nu textele.
 */
function checkBoth(...a: Parameters<typeof check>) {
  const ro = withLang("ro", () => check(...a));
  const en = withLang("en", () => check(...a));
  return { ...ro, fields: ro.fields.map((f, i) => ({ ...f, en: { label: en.fields[i].label, value: en.fields[i].value } })) };
}

// ── Citire directă (fără AI) pentru tabele cu antet recunoscut: Excel / CSV de la platforme ──
const COL: Record<string, RegExp> = {
  categorie: /^(categorie|categoria|kategorie|preiskategorie|category|cat)\b/,
  pret: /^(pret|preis|price)/,
  bilete: /^(nr bilete|bilete|tickets|anzahl|cantitate|qty|quantity)/,
  valoare: /^(valoare bruta|valoare|umsatz|gross|brut|incasari)/,
  comision: /^(comision|gebuhr|gebuehr|fee|commission)/,
  data: /^(data|datum|date)$/,
  eveniment: /^(eveniment|veranstaltung|event)/,
};

/** Număr dintr-o celulă: „4.680,00”, „4,680.00”, „390.00”, „304.2”. */
export function parseNum(s: string): number | null {
  const t = s.replace(/\s|lei|ron/gi, "");
  if (!/^-?[\d.,]+$/.test(t)) return null;
  const lastDot = t.lastIndexOf("."), lastComma = t.lastIndexOf(",");
  const dec = lastDot > lastComma ? "." : lastComma > lastDot ? "," : "";
  const thousands = dec === "." ? /,/g : /\./g;
  let norm = t.replace(thousands, "");
  // „4.680” (un singur punct, urmat de exact 3 cifre, fără zecimale) e mii în formatul românesc
  if (dec === "." && /^\d{1,3}\.\d{3}$/.test(t)) norm = t.replace(".", "");
  const n = Number(dec === "," ? norm.replace(",", ".") : norm);
  return Number.isFinite(n) ? n : null;
}

/**
 * Citește un raport tabelar direct, fără AI. Întoarce null dacă nu recunoaște antetul; rezultatul trece apoi prin
 * aceleași verificări ca o citire AI (preț × bilete, totaluri, categorii, cifre prezente în fișier).
 */
export function readTabular(text: string, cats: { name: string; price: number }[]): ReportRead | null {
  const rows = text.split("\n").map((l) => (l.includes(";") ? l.split(";") : l.split(/\t|,(?=(?:[^"]*"[^"]*")*[^"]*$)/)).map((c) => c.replace(/^"|"$/g, "").trim()));
  const key = (c: string) => norm(c).replace(/ (ron|lei)$/, "");
  const hi = rows.findIndex((r) => {
    const k = r.map(key);
    return k.some((c) => COL.categorie.test(c)) && k.some((c) => COL.bilete.test(c)) && k.some((c) => COL.valoare.test(c));
  });
  if (hi < 0) return null;
  const head = rows[hi].map(key);
  // Fiecare coloană e luată o singură dată, în ordinea din COL („Preiskategorie” e categoria, nu prețul).
  const taken = new Set<number>();
  const idx = Object.fromEntries(Object.entries(COL).map(([k, re]) => {
    const i = head.findIndex((c, j) => !taken.has(j) && re.test(c));
    if (i >= 0) taken.add(i);
    return [k, i];
  })) as Record<keyof typeof COL, number>;
  const before = rows.slice(0, hi);
  const after = (re: RegExp) => { for (const r of before) { const i = r.findIndex((c) => re.test(norm(c))); if (i >= 0) return r.slice(i + 1).find((c) => c) ?? ""; } return ""; };
  const linii: ReportRead["linii"] = [];
  let total: string[] | null = null;
  for (const r of rows.slice(hi + 1)) {
    if (!r.some((c) => c)) continue;
    if (/^(total|summe|sum|totaluri)\b/.test(norm(r[0] ?? ""))) { total = r; break; }
    const cat = r[idx.categorie] ?? "", price = parseNum(r[idx.pret] ?? ""), qty = parseNum(r[idx.bilete] ?? ""), gross = parseNum(r[idx.valoare] ?? "");
    if (!cat || price == null || qty == null || gross == null) continue;
    const match = cats.find((c) => nameMatches(cat, c.name) && near(c.price, price, 0.01));
    linii.push({
      categorie_raport: cat, categorie_eveniment: match?.name ?? "", pret_unitar: price, bilete: Math.round(qty), valoare_bruta: gross,
      comision: idx.comision >= 0 ? parseNum(r[idx.comision] ?? "") : null, data: idx.data >= 0 ? r[idx.data] ?? "" : "", moneda: "",
    });
  }
  if (!linii.length) return null;
  const dates = linii.map((l) => l.data).filter((d) => /\d{1,2}\.\d{1,2}\.\d{4}/.test(d)).sort((a, b) => (toIso(a) ?? "").localeCompare(toIso(b) ?? ""));
  const evCol = idx.eveniment >= 0 ? rows[hi + 1]?.[idx.eveniment] ?? "" : "";
  // Moneda: un rând „Monedă: EUR” deasupra tabelului sau moneda din capul de tabel („Valoare (EUR)”, „Betrag €”).
  const curCell = after(/^(moneda|currency|wahrung|valuta)\b/);
  const curHead = rows[hi].join(" ").match(/€|\b(lei|ron|eur|usd|gbp|chf|huf|pln|czk|bgn)\b/i)?.[0] ?? "";
  return {
    platforma: "", eveniment: evCol || after(/^(veranstaltung|event|eveniment)\b/), cumulativ: false, observatii: "", moneda: curCell || curHead,
    perioada: after(/^(zeitraum|period|perioada)\b/) || (dates.length ? `${dates[0]} – ${dates.at(-1)}` : ""),
    linii,
    total_bilete: total && idx.bilete >= 0 ? (parseNum(total[idx.bilete] ?? "") ?? null) : null,
    total_brut: total && idx.valoare >= 0 ? parseNum(total[idx.valoare] ?? "") : null,
    total_comision: total && idx.comision >= 0 ? parseNum(total[idx.comision] ?? "") : null,
    text_sursa: rows.slice(Math.max(0, hi - 3), hi + 1 + linii.length + 1).map((r) => r.join(" ; ")),
  };
}

function toIso(s: string): string | null {
  const m = s.match(/(\d{1,2})\.(\d{1,2})\.(\d{4})/);
  return m ? `${m[3]}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}` : null;
}

/** Extrage un raport și îl lasă „de verificat”, cu rândurile și câmpurile nesigure. Nu aruncă: erorile ajung în note. */
export async function extractReport(reportId: number): Promise<void> {
  const db = getDb();
  const r = db.prepare("SELECT id, event_id, platform_id, source_kind, file_path, extraction FROM sales_reports WHERE id = ?").get(reportId) as ReportRow | undefined;
  if (!r) return;
  const report = r; // pentru funcția save de mai jos (TypeScript nu păstrează îngustarea în funcții interne)
  const prev = json<Extraction & { stored?: string; pending?: boolean }>(r.extraction, {});
  // Notele se salvează în ambele limbi; `note` (română) rămâne și cheia stării („se citește”, „în coadă”).
  const setNote = (fn: () => string, pending: boolean) => {
    const n = both(fn);
    db.prepare("UPDATE sales_reports SET extraction = ? WHERE id = ?").run(JSON.stringify({ ...prev, pending, note: n.ro, note_en: n.en }), reportId);
  };

  const event = db.prepare("SELECT * FROM events WHERE id = ?").get(r.event_id) as EventRow;
  const meta = json<EventMeta>(event.meta, {});
  const platform = db.prepare("SELECT name FROM platforms WHERE id = ?").get(r.platform_id) as { name: string };
  setNote(() => t("Se citește raportul…", "Reading the report…"), true);

  try {
    const { docs, files } = await loadInput(r, prev.stored);
    const sourceText = docs.length ? docs.map((d) => d.text).join("\n") : undefined;

    // Întâi citirea directă, fără AI (Excel / CSV cu antet recunoscut). Dacă trece verificările (sau rămâne doar o
    // întrebare de categorie pentru organizator), nu mai cerem nimic AI-ului: mai sigur, mai rapid, fără abonament.
    const direct = sourceText && r.source_kind !== "link" ? readTabular(sourceText, meta.categories ?? []) : null;
    if (direct) {
      const cd = checkBoth(direct, event, meta, r.platform_id, platform.name, sourceText);
      if (!cd.misread || !aiAvailable()) return void save(direct, cd, 0, () => t("citit direct din fișier, fără AI", "read straight from the file, without AI"));
    }
    if (!aiAvailable()) return void setNote(() => t("Citirea automată e oprită. Raportul e păstrat și se citește când pornește.", "Automatic reading is off. The report is kept and will be read when it's back on."), true);
    const readOnce = (extra = "") => structured(
      SYSTEM, docs,
      `Raport încărcat pentru evenimentul „${event.name}” (${event.venue ?? ""}, ${event.starts_at.slice(0, 10)}), platforma aleasă: ${platform.name}.\n` +
        `Categoriile evenimentului: ${(meta.categories ?? []).map((c) => `${c.name} (${c.price} ${unit(meta.currency ?? BASE)})`).join(", ") || "necunoscute"}.\n` +
        `Transcrie raportul în structura cerută.${extra}`,
      ReportRead, files,
    );
    let read = await readOnce();
    if (!read) return void setNote(() => t("Raportul nu s-a putut citi. Încearcă din nou.", "The report couldn't be read. Try again."), true);
    const obs = read.observatii;
    if (!read.linii.length) return void setNote(() => t(`Nu am găsit rânduri de vânzare în raport.${obs ? ` ${obs}` : ""}`, `No sales rows found in the report.${obs ? ` ${obs}` : ""}`), true);

    // O categorie nouă e o întrebare pentru organizator; orice altă nepotrivire (totaluri, valori, eveniment)
    // înseamnă probabil o citire greșită, așa că raportul se citește încă o dată și se păstrează citirea care se adună.
    let c = checkBoth(read, event, meta, r.platform_id, platform.name, sourceText);
    let reads = 1;
    if (c.misread) {
      setNote(() => t("Citim raportul a doua oară…", "Reading the report a second time…"), true);
      reads = 2;
      const again = await readOnce("\nE a doua citire: prima nu s-a adunat. Verifică fiecare cifră; suma rândurilor trebuie să dea totalul scris în raport.");
      if (again?.linii.length) {
        const c2 = checkBoth(again, event, meta, r.platform_id, platform.name, sourceText);
        if (c2.blocking.length < c.blocking.length) { read = again; c = c2; }
      }
    }
    save(read, c, reads);
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    setNote(() => t(`Citirea a eșuat: ${msg}`, `Reading failed: ${msg}`), true);
  }

  function save(read: ReportRead, c: ReturnType<typeof checkBoth>, reads: number, how?: () => string) {
    const auto = c.blocking.length === 0;
    const h = how ? both(how) : null;
    const extraction: Extraction & { stored?: string; cumulative?: boolean; auto?: unknown; reads?: number; metoda?: string } = {
      stored: prev.stored, confidence: c.confidence, reads, rows: c.lines.length, source_text: read.text_sursa.slice(0, 40),
      note: [h?.ro, read.observatii].filter(Boolean).join(" · ") || undefined,
      note_en: [h?.en, read.observatii].filter(Boolean).join(" · ") || undefined,
      fields: c.fields, cumulative: read.cumulativ,
      metoda: reads === 0 ? "direct" : "ai",
      auto: auto ? { confirmat: new Date().toISOString(), motiv: "toate verificările au trecut" } : { asteapta: c.blocking },
    };
    tx((db) => {
      db.prepare("DELETE FROM sales_lines WHERE report_id = ?").run(reportId);
      const ins = db.prepare(
        "INSERT INTO sales_lines (report_id, event_id, platform_id, category, unit_price, tickets, gross, commission, sold_on, uncertain, currency) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
      );
      for (const l of c.lines) ins.run(reportId, report.event_id, report.platform_id, l.category, l.unit_price, l.tickets, l.gross, l.commission, l.sold_on, JSON.stringify(l.uncertain), l.currency);
      db.prepare("UPDATE sales_reports SET extraction = ?, status = ? WHERE id = ?").run(JSON.stringify(extraction), auto ? "confirmat" : "de_verificat", reportId);
      if (auto && read.cumulativ) replacePrevious(db, reportId);
    });
  }
}

/**
 * Un raport cumulat confirmat face inutile rapoartele anterioare de la aceeași platformă și eveniment: le marcăm
 * „înlocuit”, ca vânzările să nu se adune de două ori (calculele citesc doar „confirmat”).
 */
export function replacePrevious(db: ReturnType<typeof getDb>, reportId: number) {
  const r = db.prepare("SELECT event_id, platform_id FROM sales_reports WHERE id = ?").get(reportId) as { event_id: string; platform_id: string };
  db.prepare("UPDATE sales_reports SET status = 'inlocuit' WHERE event_id = ? AND platform_id = ? AND status = 'confirmat' AND id < ?").run(r.event_id, r.platform_id, reportId);
}
