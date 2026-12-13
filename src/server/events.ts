import { notFound } from "next/navigation";
import { getDb } from "./db.ts";
import { decont } from "./calc/decont.ts";
import { dayMonth } from "../components/format.ts";

export type EventRow = {
  id: string; name: string; venue: string | null; city: string | null; starts_at: string;
  capacity: number | null; accent: string; kind: string; outdoor: number; meta: string; venue_id: string | null;
  /** Țara în care are loc (ISO 3166-1 alpha-2); lipsă = RO. Alege pachetul de obligații (data/legal/jurisdictii). */
  country?: string;
  /** Contul care deține evenimentul: fiecare organizator vede doar evenimentele lui. */
  owner_id?: number | null;
};

/** Evenimentele unui cont. */
export function listEvents(ownerId: number | null): EventRow[] {
  if (ownerId == null) return [];
  return getDb().prepare("SELECT * FROM events WHERE owner_id = ? ORDER BY starts_at").all(ownerId) as EventRow[];
}

/** Toate evenimentele, din toate conturile: doar pentru joburile de sistem (rapoartele programate, ciclul juridic). */
export function listAllEvents(): EventRow[] {
  return getDb().prepare("SELECT * FROM events ORDER BY starts_at").all() as EventRow[];
}

export function getEvent(id: string): EventRow | undefined {
  return getDb().prepare("SELECT * FROM events WHERE id = ?").get(id) as EventRow | undefined;
}

export function shortDate(iso: string): string {
  return dayMonth(iso.slice(0, 10));
}

export function pill(e: EventRow) {
  const reviews = (getDb().prepare("SELECT COUNT(*) n FROM sales_reports WHERE event_id = ? AND status = 'de_verificat'").get(e.id) as { n: number }).n;
  return {
    id: e.id, name: e.name, meta: [e.venue, shortDate(e.starts_at)].filter(Boolean).join(" · "),
    badges: { decont: decont(e).diffs, rapoarte: reviews },
  };
}

/** Evenimentul, doar dacă aparține contului logat (altfel undefined). Pentru rute și acțiuni. */
export async function ownEvent(id: string): Promise<EventRow | undefined> {
  const { currentUser } = await import("./session.ts");
  const user = await currentUser();
  const e = getEvent(id);
  return e && user && e.owner_id === user.id ? e : undefined;
}

const CHILD = {
  filing: "SELECT 1 FROM filings WHERE id = ? AND event_id = ?",
  report: "SELECT 1 FROM sales_reports WHERE id = ? AND event_id = ?",
  artist: "SELECT 1 FROM artist_engagements WHERE id = ? AND event_id = ?",
  offer: "SELECT 1 FROM offers o JOIN rfqs r ON r.id = o.rfq_id WHERE o.id = ? AND r.event_id = ?",
} as const;

/** Acțiunile primesc și id-ul unui rând (depunere, raport, artist, ofertă): îl acceptăm doar dacă e al evenimentului. */
export function requireChild(kind: keyof typeof CHILD, rowId: number, eventId: string): void {
  if (!getDb().prepare(CHILD[kind]).get(rowId, eventId)) notFound();
}

/**
 * Pentru pagini și acțiuni: evenimentul contului logat sau 404 (și pentru un eveniment al altui cont, ca să nu se afle
 * că există). Layout-ul și pagina se randează în paralel, deci verifică amândouă.
 */
export async function requireEvent(id: string): Promise<EventRow> {
  const e = await ownEvent(id);
  if (!e) notFound();
  return e;
}
