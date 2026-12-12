import { notFound } from "next/navigation";
import { getDb } from "./db.ts";
import { decont } from "./calc/decont.ts";

export type EventRow = {
  id: string; name: string; venue: string | null; city: string | null; starts_at: string;
  capacity: number | null; accent: string; kind: string; outdoor: number; meta: string; venue_id: string | null;
  /** Țara în care are loc (ISO 3166-1 alpha-2); lipsă = RO. Alege pachetul de obligații (data/legal/jurisdictii). */
  country?: string;
};

export function listEvents(): EventRow[] {
  return getDb().prepare("SELECT * FROM events ORDER BY starts_at").all() as EventRow[];
}

export function getEvent(id: string): EventRow | undefined {
  return getDb().prepare("SELECT * FROM events WHERE id = ?").get(id) as EventRow | undefined;
}

const MONTHS = ["ian", "feb", "mar", "apr", "mai", "iun", "iul", "aug", "sep", "oct", "nov", "dec"];
export function shortDate(iso: string): string {
  const d = new Date(iso);
  return `${d.getDate()} ${MONTHS[d.getMonth()]}`;
}

export function pill(e: EventRow) {
  const reviews = (getDb().prepare("SELECT COUNT(*) n FROM sales_reports WHERE event_id = ? AND status = 'de_verificat'").get(e.id) as { n: number }).n;
  return {
    id: e.id, name: e.name, meta: [e.venue, shortDate(e.starts_at)].filter(Boolean).join(" · "),
    badges: { decont: decont(e).diffs, rapoarte: reviews },
  };
}

/** Pentru pagini: evenimentul sau 404. (Layout-ul și pagina se randează în paralel, deci verifică amândouă.) */
export async function requireEvent(id: string): Promise<EventRow> {
  const e = getEvent(id);
  if (!e) notFound();
  return e;
}
