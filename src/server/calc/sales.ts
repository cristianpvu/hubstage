import { getDb, json } from "../db.ts";
import type { EventRow } from "../events.ts";
import { convert } from "../fx.ts";
import { addTo, BASE, type Money } from "../../money.ts";
import { lang } from "../../i18n.ts";

// Vânzările unui eveniment, așa cum le cer ecranele din design: pe zile, pe categorii, ultimele rânduri, rapoartele.
// Contează doar rapoartele confirmate (automat sau de organizator) (status = 'confirmat'), la fel ca în declarații.

/** Prețul unei categorii e în moneda evenimentului (EventMeta.currency). */
export type Category = { name: string; price: number; capacity: number };
/**
 * Contractul cu o platformă: comisionul, referința, adresa la care se trimit reclamațiile de decont, moneda în care
 * platforma virează banii (lipsă = moneda evenimentului) și termenii de plată: la câte zile după eveniment vine
 * decontul final și avansul primit înainte.
 */
export type Contract = { procent: number; ref?: string; email?: string; moneda?: string; plata_zile?: number; avans?: number };
export type EventMeta = {
  demo?: boolean; status?: "vanzare" | "presale" | "inchis" | "decont_deschis" | "ciorna"; poster?: string; tagline?: string;
  /** Afișul evenimentului: o imagine servită din public/ (ex. /posters/x.webp). */
  image?: string;
  categories?: Category[]; contracts?: Record<string, Contract>; platforms?: string[]; organizer?: string;
  /** Categorii din rapoarte potrivite o dată de organizator: numele din raport (normalizat) → categoria evenimentului. */
  aliases?: Record<string, string>;
  /** Ținta organizatorului (implicit: capacitatea) și momentele de marketing marcate pe graficul de ritm. */
  tinta?: { bilete?: number; lei?: number };
  momente?: { data: string; eticheta: string }[];
  /** Moneda evenimentului (ISO 4217): a prețurilor din categorii și a cifrelor din Tablou. Lipsă = RON. */
  currency?: string;
  /** Țara evenimentului (ISO 3166, două litere). Lipsă = RO. */
  country?: string;
  /** Intrare liberă: fără categorii de bilete; avizele și raportările rămân. */
  gratuit?: boolean;
  artists?: string[]; cui?: string;
  /** Textul din care a pornit evenimentul (email lipit, brief, email redirecționat), ca dovadă. */
  intake?: { text: string; at: string; via?: "formular" | "email" };
  /** Integrări declarate de organizator, pe platformă: linkul public de raport (îl citim) și dacă există o cheie API. */
  integrari?: Record<string, { link?: string; cheie?: string }>;
  /** Procent din încasări ținut deoparte pentru retururi (anulare, amânare). Implicit 0. */
  rezerva_retur?: number;
  /** Versiunea linkurilor de raport partajate (crește la revocare) și cui se trimite raportul săptămânal. */
  share_v?: number; share_emails?: { email: string; scope: string; freq?: "zilnic" | "luni"; last?: string; lang?: "en" | "ro" }[];
};

export const metaOf = (e: EventRow) => json<EventMeta>(e.meta, {});
export const eventCurrency = (e: EventRow) => metaOf(e).currency ?? BASE;
/** Moneda în care virează o platformă: a contractului, altfel a evenimentului. */
export const payoutCurrency = (e: EventRow, platformId: string) => metaOf(e).contracts?.[platformId]?.moneda ?? eventCurrency(e);

/** Ziua unui rând de vânzare, pentru curs: data vânzării, altfel ziua în care a venit raportul. */
const LINE_DAY = "COALESCE(l.sold_on, substr(r.received_at, 1, 10))";

/**
 * Sume adunate din rânduri în monede diferite: fiecare rând convertit în moneda `to` la cursul BNR din ziua lui.
 * `by` păstrează sumele originale pe monede; `gaps` spune ce n-a putut fi convertit (lipsește cursul), iar acele
 * rânduri nu intră în `gross` (un total care nu include tot spune asta, nu ghicește).
 */
export type Converted = { gross: number; commission: number; by: Money; commissionBy: Money; gaps: string[]; converted: boolean };
export function convertRows(rows: { currency: string; day: string; gross: number; commission: number | null }[], to: string): Converted {
  const out: Converted = { gross: 0, commission: 0, by: {}, commissionBy: {}, gaps: [], converted: false };
  for (const r of rows) {
    addTo(out.by, r.currency, r.gross);
    if (r.commission) addTo(out.commissionBy, r.currency, r.commission);
    if (r.currency === to) { out.gross += r.gross; out.commission += r.commission ?? 0; continue; }
    const g = convert(r.gross, r.currency, to, r.day);
    const c = convert(r.commission ?? 0, r.currency, to, r.day);
    if (!g.ok || !c.ok) { const gap = !g.ok ? g.gap : (c as { gap: string }).gap; if (!out.gaps.includes(gap)) out.gaps.push(gap); continue; }
    out.gross += g.amount; out.commission += c.amount; out.converted = true;
  }
  out.gross = Math.round(out.gross * 100) / 100;
  out.commission = Math.round(out.commission * 100) / 100;
  return out;
}

/** Totalurile vânzărilor confirmate ale unui eveniment, în moneda cerută (implicit a evenimentului). */
export function eventTotals(e: EventRow, to: string = eventCurrency(e)): Converted & { tickets: number; currency: string } {
  const rows = getDb()
    .prepare(
      `SELECT l.currency, ${LINE_DAY} day, SUM(l.gross) gross, SUM(COALESCE(l.commission, 0)) commission, SUM(l.tickets) tickets
       FROM sales_lines l ${CONFIRMED} WHERE l.event_id = ? GROUP BY l.currency, day`,
    )
    .all(e.id) as { currency: string; day: string; gross: number; commission: number; tickets: number }[];
  return { ...convertRows(rows, to), tickets: rows.reduce((a, r) => a + r.tickets, 0), currency: to };
}

const CONFIRMED = "JOIN sales_reports r ON r.id = l.report_id AND r.status = 'confirmat'";

export type PlatformRow = { id: string; name: string; color: string | null };
export function allPlatforms(): PlatformRow[] {
  return getDb().prepare("SELECT id, name, color FROM platforms ORDER BY rowid").all() as PlatformRow[];
}

/**
 * Brut și bilete pe zi și platformă, pentru graficul „Vânzări pe zile”. `lastDays` = 0 înseamnă toată vânzarea.
 * Brutul e în moneda `currency` (a evenimentului), fiecare zi convertită la cursul ei.
 */
export function dailySeries(eventId: string, lastDays = 0, currency: string = BASE) {
  const raw = getDb()
    .prepare(
      `SELECT l.sold_on day, l.platform_id pid, l.currency, SUM(l.gross) gross, SUM(l.tickets) tickets
       FROM sales_lines l ${CONFIRMED} WHERE l.event_id = ? AND l.sold_on IS NOT NULL GROUP BY day, pid, l.currency ORDER BY day`,
    )
    .all(eventId) as { day: string; pid: string; currency: string; gross: number; tickets: number }[];
  const byKey = new Map<string, { day: string; pid: string; gross: number; tickets: number }>();
  for (const r of raw) {
    const k = `${r.day}|${r.pid}`;
    const c = r.currency === currency ? { ok: true as const, amount: r.gross } : convert(r.gross, r.currency, currency, r.day);
    const o = byKey.get(k) ?? { day: r.day, pid: r.pid, gross: 0, tickets: 0 };
    o.gross += c.ok ? c.amount : 0;
    o.tickets += r.tickets;
    byKey.set(k, o);
  }
  const rows = [...byKey.values()];
  let days = [...new Set(rows.map((r) => r.day))].sort();
  if (lastDays > 0 && days.length) {
    const end = Date.parse(days[days.length - 1]);
    days = days.filter((d) => end - Date.parse(d) < lastDays * 86400000);
  }
  const pids = [...new Set(rows.map((r) => r.pid))];
  const series = pids.map((pid) => ({
    pid,
    gross: days.map((d) => rows.find((r) => r.day === d && r.pid === pid)?.gross ?? 0),
    tickets: days.map((d) => rows.find((r) => r.day === d && r.pid === pid)?.tickets ?? 0),
  }));
  return { days, series };
}

/** Bilete vândute pe categorie, față de capacitatea categoriei din meta. */
export function categorySales(e: EventRow) {
  const cats = metaOf(e).categories ?? [];
  const sold = getDb()
    .prepare(`SELECT l.category, SUM(l.tickets) t FROM sales_lines l ${CONFIRMED} WHERE l.event_id = ? GROUP BY l.category`)
    .all(e.id) as { category: string | null; t: number }[];
  return cats.map((c) => ({ ...c, sold: sold.find((s) => s.category === c.name)?.t ?? 0 }));
}

export type LineRow = {
  id: number; sold_on: string | null; platform_id: string; category: string | null; unit_price: number | null; currency: string;
  tickets: number; gross: number; commission: number | null; report_id: number; file_path: string | null; status: string; uncertain: string;
};

/** Ultimele rânduri de vânzare (din toate rapoartele, inclusiv cele încă de verificat, marcate ca atare). */
export function latestLines(eventId: string, limit: number, offset: number): { rows: LineRow[]; total: number } {
  const db = getDb();
  const rows = db
    .prepare(
      `SELECT l.id, l.sold_on, l.platform_id, l.category, l.unit_price, l.currency, l.tickets, l.gross, l.commission, l.report_id, r.file_path, r.status, l.uncertain
       FROM sales_lines l JOIN sales_reports r ON r.id = l.report_id WHERE l.event_id = ?
       ORDER BY l.sold_on DESC, l.id DESC LIMIT ? OFFSET ?`,
    )
    .all(eventId, limit, offset) as LineRow[];
  const total = (db.prepare("SELECT COUNT(*) n FROM sales_lines WHERE event_id = ?").get(eventId) as { n: number }).n;
  return { rows, total };
}

export type ReportRow = {
  id: number; event_id: string; event_name: string; platform_id: string; source_kind: string; file_path: string | null;
  received_at: string; status: string; extraction: string | null; rows: number; tickets: number; gross: number; commission: number; unsure: number;
  /** Moneda rândurilor raportului (un raport e într-o singură monedă; dacă are mai multe, „gross” nu se poate aduna). */
  currency: string; currencies: number;
};

export function reports(filter: { eventId?: string; status?: string } = {}): ReportRow[] {
  const where: string[] = [];
  const args: string[] = [];
  if (filter.eventId) { where.push("r.event_id = ?"); args.push(filter.eventId); }
  if (filter.status) { where.push("r.status = ?"); args.push(filter.status); }
  return getDb()
    .prepare(
      `SELECT r.id, r.event_id, e.name event_name, r.platform_id, r.source_kind, r.file_path, r.received_at, r.status, r.extraction,
              COUNT(l.id) rows, COALESCE(SUM(l.tickets),0) tickets, COALESCE(SUM(l.gross),0) gross, COALESCE(SUM(l.commission),0) commission,
              COALESCE(SUM(CASE WHEN l.uncertain <> '[]' THEN 1 ELSE 0 END),0) unsure,
              COALESCE(MIN(l.currency), 'RON') currency, COUNT(DISTINCT l.currency) currencies
       FROM sales_reports r JOIN events e ON e.id = r.event_id LEFT JOIN sales_lines l ON l.report_id = r.id
       ${where.length ? "WHERE " + where.join(" AND ") : ""}
       GROUP BY r.id ORDER BY r.received_at DESC, r.id DESC`,
    )
    .all(...args) as ReportRow[];
}

/** Ultimul raport primit de pe fiecare platformă (pentru coloana „Sursă” din Tablou). */
export function lastReportByPlatform(eventId: string): Record<string, ReportRow> {
  const out: Record<string, ReportRow> = {};
  for (const r of reports({ eventId })) if (!out[r.platform_id]) out[r.platform_id] = r;
  return out;
}

/** Un câmp verificat al unui raport. `label`/`value` în română; `en` în engleză (rapoartele citite de acum încolo). */
export type ExtractionField = {
  key?: string; label: string; value: string; sure: boolean; options?: string[]; choice?: string; raw?: string;
  en?: { label: string; value: string };
};
export type Extraction = {
  confidence?: number; rows?: number; source_text?: string[]; note?: string; note_en?: string;
  fields?: ExtractionField[];
};
export const extractionOf = (r: Pick<ReportRow, "extraction">) => json<Extraction>(r.extraction, {});
/** Textul unui câmp, în limba interfeței. */
export const fieldText = (f: ExtractionField) => (lang() === "en" && f.en ? f.en : { label: f.label, value: f.value });
/** Nota unui raport, în limba interfeței. */
export const noteText = (ex: Extraction) => (lang() === "en" ? ex.note_en ?? ex.note : ex.note);

/**
 * Unde e un raport în flux: se citește, a intrat în vânzări, așteaptă o singură alegere (o categorie nouă),
 * nu se adună (sau nu s-a putut citi), a fost înlocuit de un raport cumulat mai nou, ori a fost șters.
 */
export type ReportState = "citire" | "adaugat" | "intrebare" | "problema" | "inlocuit" | "respins";
export function reportState(r: Pick<ReportRow, "status" | "extraction">): ReportState {
  const ex = json<Extraction & { pending?: boolean }>(r.extraction, {});
  if (r.status === "respins") return "respins";
  if (r.status === "inlocuit") return "inlocuit";
  if (r.status === "confirmat") return "adaugat";
  if (ex.pending) return /coad|citește|citim/i.test(ex.note ?? "") ? "citire" : "problema";
  const unsure = (ex.fields ?? []).filter((f) => !f.sure);
  return unsure.length && unsure.every((f) => f.options?.length) ? "intrebare" : "problema";
}

/**
 * Brutul pe zi, adunat pe mai multe evenimente, pe ultimele `days` zile până la `to` inclusiv (zilele fără vânzări = 0).
 * În lei: vânzările în valută sunt convertite la cursul BNR din ziua lor.
 */
export function dailyTotals(eventIds: string[], to: string, days = 30): { day: string; gross: number }[] {
  const out: { day: string; gross: number }[] = [];
  const end = Date.parse(to.slice(0, 10));
  for (let i = days - 1; i >= 0; i--) out.push({ day: new Date(end - i * 86400000).toISOString().slice(0, 10), gross: 0 });
  if (!eventIds.length) return out;
  const rows = getDb()
    .prepare(
      `SELECT l.sold_on day, l.currency, SUM(l.gross) gross FROM sales_lines l ${CONFIRMED}
       WHERE l.event_id IN (${eventIds.map(() => "?").join(",")}) AND l.sold_on BETWEEN ? AND ? GROUP BY day, l.currency`,
    )
    .all(...eventIds, out[0].day, out[out.length - 1].day) as { day: string; currency: string; gross: number }[];
  for (const r of rows) {
    const o = out.find((x) => x.day === r.day);
    const c = convert(r.gross, r.currency, BASE, r.day);
    if (o && c.ok) o.gross += c.amount;
  }
  return out;
}

/** Bilete vândute pe categorie și platformă (doar rapoarte confirmate), pentru harta sălii. */
export function soldByCategoryPlatform(eventId: string): { category: string; platform: string; tickets: number }[] {
  return getDb()
    .prepare(`SELECT l.category category, l.platform_id platform, SUM(l.tickets) tickets FROM sales_lines l ${CONFIRMED} WHERE l.event_id = ? AND l.category IS NOT NULL GROUP BY l.category, l.platform_id`)
    .all(eventId) as { category: string; platform: string; tickets: number }[];
}

/** Vânzările confirmate pe platforme, în moneda cerută (fiecare zi la cursul ei); `by` = sumele originale pe monede. */
export type PlatformSale = Converted & { platformId: string; name: string; color: string | null; tickets: number };
export function platformSales(e: EventRow, to: string = eventCurrency(e)): PlatformSale[] {
  const rows = getDb()
    .prepare(
      `SELECT p.id pid, p.name, p.color, l.currency, ${LINE_DAY} day, SUM(l.gross) gross, SUM(COALESCE(l.commission, 0)) commission, SUM(l.tickets) tickets
       FROM sales_lines l ${CONFIRMED} JOIN platforms p ON p.id = l.platform_id WHERE l.event_id = ? GROUP BY p.id, l.currency, day`,
    )
    .all(e.id) as { pid: string; name: string; color: string | null; currency: string; day: string; gross: number; commission: number; tickets: number }[];
  const pids = [...new Set(rows.map((r) => r.pid))];
  return pids.map((pid) => {
    const rs = rows.filter((r) => r.pid === pid);
    return { platformId: pid, name: rs[0].name, color: rs[0].color, tickets: rs.reduce((a, r) => a + r.tickets, 0), ...convertRows(rs, to) };
  }).sort((a, b) => b.gross - a.gross);
}
