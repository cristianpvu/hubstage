import { getDb, json } from "../db.ts";
import type { EventRow } from "../events.ts";

// Vânzările unui eveniment, așa cum le cer ecranele din design: pe zile, pe categorii, ultimele rânduri, rapoartele.
// Contează doar rapoartele confirmate (automat sau de organizator) (status = 'confirmat'), la fel ca în declarații.

export type Category = { name: string; price: number; capacity: number };
/** Contractul cu o platformă: comisionul, referința și adresa la care se trimit reclamațiile de decont. */
export type Contract = { procent: number; ref?: string; email?: string };
export type EventMeta = {
  demo?: boolean; status?: "vanzare" | "presale" | "inchis" | "decont_deschis" | "ciorna"; poster?: string; tagline?: string;
  categories?: Category[]; contracts?: Record<string, Contract>; platforms?: string[]; organizer?: string;
  /** Categorii din rapoarte potrivite o dată de organizator: numele din raport (normalizat) → categoria evenimentului. */
  aliases?: Record<string, string>;
  /** Ținta organizatorului (implicit: capacitatea) și momentele de marketing marcate pe graficul de ritm. */
  tinta?: { bilete?: number; lei?: number };
  momente?: { data: string; eticheta: string }[];
};

export const metaOf = (e: EventRow) => json<EventMeta>(e.meta, {});

const CONFIRMED = "JOIN sales_reports r ON r.id = l.report_id AND r.status = 'confirmat'";

export type PlatformRow = { id: string; name: string; color: string | null };
export function allPlatforms(): PlatformRow[] {
  return getDb().prepare("SELECT id, name, color FROM platforms ORDER BY rowid").all() as PlatformRow[];
}

/** Brut și bilete pe zi și platformă, pentru graficul „Vânzări pe zile”. `lastDays` = 0 înseamnă toată vânzarea. */
export function dailySeries(eventId: string, lastDays = 0) {
  const rows = getDb()
    .prepare(
      `SELECT l.sold_on day, l.platform_id pid, SUM(l.gross) gross, SUM(l.tickets) tickets
       FROM sales_lines l ${CONFIRMED} WHERE l.event_id = ? AND l.sold_on IS NOT NULL GROUP BY day, pid ORDER BY day`,
    )
    .all(eventId) as { day: string; pid: string; gross: number; tickets: number }[];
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
  id: number; sold_on: string | null; platform_id: string; category: string | null; unit_price: number | null;
  tickets: number; gross: number; commission: number | null; report_id: number; file_path: string | null; status: string; uncertain: string;
};

/** Ultimele rânduri de vânzare (din toate rapoartele, inclusiv cele încă de verificat, marcate ca atare). */
export function latestLines(eventId: string, limit: number, offset: number): { rows: LineRow[]; total: number } {
  const db = getDb();
  const rows = db
    .prepare(
      `SELECT l.id, l.sold_on, l.platform_id, l.category, l.unit_price, l.tickets, l.gross, l.commission, l.report_id, r.file_path, r.status, l.uncertain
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
              COALESCE(SUM(CASE WHEN l.uncertain <> '[]' THEN 1 ELSE 0 END),0) unsure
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

export type Extraction = {
  confidence?: number; rows?: number; source_text?: string[]; note?: string;
  fields?: { label: string; value: string; sure: boolean; options?: string[]; choice?: string }[];
};
export const extractionOf = (r: Pick<ReportRow, "extraction">) => json<Extraction>(r.extraction, {});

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

/** Brutul pe zi, adunat pe mai multe evenimente, pe ultimele `days` zile până la `to` inclusiv (zilele fără vânzări = 0). */
export function dailyTotals(eventIds: string[], to: string, days = 30): { day: string; gross: number }[] {
  const out: { day: string; gross: number }[] = [];
  const end = Date.parse(to.slice(0, 10));
  for (let i = days - 1; i >= 0; i--) out.push({ day: new Date(end - i * 86400000).toISOString().slice(0, 10), gross: 0 });
  if (!eventIds.length) return out;
  const rows = getDb()
    .prepare(
      `SELECT l.sold_on day, SUM(l.gross) gross FROM sales_lines l ${CONFIRMED}
       WHERE l.event_id IN (${eventIds.map(() => "?").join(",")}) AND l.sold_on BETWEEN ? AND ? GROUP BY day`,
    )
    .all(...eventIds, out[0].day, out[out.length - 1].day) as { day: string; gross: number }[];
  for (const r of rows) { const o = out.find((x) => x.day === r.day); if (o) o.gross = r.gross; }
  return out;
}

/** Bilete vândute pe categorie și platformă (doar rapoarte confirmate), pentru harta sălii. */
export function soldByCategoryPlatform(eventId: string): { category: string; platform: string; tickets: number }[] {
  return getDb()
    .prepare(`SELECT l.category category, l.platform_id platform, SUM(l.tickets) tickets FROM sales_lines l ${CONFIRMED} WHERE l.event_id = ? AND l.category IS NOT NULL GROUP BY l.category, l.platform_id`)
    .all(eventId) as { category: string; platform: string; tickets: number }[];
}
