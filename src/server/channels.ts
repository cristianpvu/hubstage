import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { getDb, json, tx } from "./db.ts";
import { demoMode } from "./demo-mode.ts";
import type { EventRow } from "./events.ts";
import type { EventMeta } from "./calc/sales.ts";
import { filingDir } from "./filings/plan.ts";
import { renderDoc } from "./filings/pdf.ts";
import { organizationOf } from "./company.ts";
import { dateRo, lei } from "../components/format.ts";

// Canalele de vânzare ale unui eveniment, fără nicio dependență externă:
//   - orice platformă: din catalog, una adăugată de organizator (doar numele) sau vânzarea proprie (casă, site, intrare);
//   - vânzările intră prin rapoarte (orice format), prin șablonul CSV sau introduse de mână („declarat de organizator”);
//   - un singur mesaj de la HubStage către toate platformele evenimentului (cererea de rapoarte);
//   - brokerul: un brief trimis deodată mai multor platforme, ofertele comparate, iar oferta acceptată devine contractul
//     evenimentului (comisionul intră în Decont, unde e verificat la fiecare plată).

export type Channel = { id: string; name: string; color: string | null; kind: "platforma" | "proprie"; owner_id: number | null; email: string | null };

export const OWN_KINDS = ["Casa de bilete", "Site propriu", "Bilete la intrare", "Invitații / protocol"];

const metaOfRow = (e: EventRow) => json<EventMeta>(e.meta, {});
export function saveMeta(eventId: string, f: (m: EventMeta) => void) {
  const db = getDb();
  const e = db.prepare("SELECT meta FROM events WHERE id = ?").get(eventId) as { meta: string } | undefined;
  if (!e) throw new Error("evenimentul nu există");
  const m = json<EventMeta>(e.meta, {});
  f(m);
  db.prepare("UPDATE events SET meta = ? WHERE id = ?").run(JSON.stringify(m), eventId);
}

/** Catalogul pe care îl vede un organizator: platformele cunoscute plus cele adăugate de el. */
export function catalog(userId?: number): Channel[] {
  return getDb().prepare("SELECT id, name, color, kind, owner_id, email FROM platforms WHERE owner_id IS NULL OR owner_id = ? ORDER BY owner_id IS NOT NULL, rowid").all(userId ?? -1) as Channel[];
}

export function eventChannels(e: EventRow, userId?: number): Channel[] {
  const ids = new Set(metaOfRow(e).platforms ?? []);
  // un canal cu vânzări confirmate face parte din eveniment chiar dacă nu a fost bifat explicit
  for (const r of getDb().prepare("SELECT DISTINCT platform_id FROM sales_reports WHERE event_id = ?").all(e.id) as { platform_id: string }[]) ids.add(r.platform_id);
  return catalog(userId).filter((c) => ids.has(c.id));
}

const COLORS = ["#7CC8FF", "#FFB86B", "#5FE0B5", "#C792EA", "#FF8FA3", "#F7D774"];
const slug = (s: string) => s.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 30);

/** Adaugă un canal la eveniment: unul din catalog (id) sau unul nou (nume + tip). */
export function addChannel(eventId: string, userId: number, input: { id?: string; name?: string; kind?: "platforma" | "proprie"; email?: string }): string {
  const db = getDb();
  let id = input.id ?? "";
  if (!id) {
    const name = (input.name ?? "").trim();
    if (name.length < 2) throw new Error("Scrie numele platformei sau al canalului.");
    const existing = db.prepare("SELECT id FROM platforms WHERE lower(name) = lower(?) AND (owner_id IS NULL OR owner_id = ?)").get(name, userId) as { id: string } | undefined;
    id = existing?.id ?? `${slug(name) || "canal"}-${userId}-${Date.now().toString(36).slice(-4)}`;
    if (!existing) {
      const n = (db.prepare("SELECT COUNT(*) n FROM platforms").get() as { n: number }).n;
      db.prepare("INSERT INTO platforms (id, name, color, kind, owner_id, email) VALUES (?, ?, ?, ?, ?, ?)")
        .run(id, name, COLORS[n % COLORS.length], input.kind ?? "platforma", userId, input.email?.trim() || null);
    }
  } else if (!db.prepare("SELECT 1 FROM platforms WHERE id = ?").get(id)) throw new Error("Platforma nu există.");
  saveMeta(eventId, (m) => { m.platforms = [...new Set([...(m.platforms ?? []), id])]; });
  return id;
}

export function removeChannel(eventId: string, platformId: string) {
  if (getDb().prepare("SELECT 1 FROM sales_reports WHERE event_id = ? AND platform_id = ? AND status = 'confirmat'").get(eventId, platformId)) {
    throw new Error("Canalul are vânzări confirmate; nu îl putem scoate din eveniment.");
  }
  saveMeta(eventId, (m) => { m.platforms = (m.platforms ?? []).filter((p) => p !== platformId); });
}

/** Contactul și comisionul din contract pentru un canal al evenimentului (introduse de organizator). */
export function saveChannelTerms(eventId: string, platformId: string, input: { email?: string; procent?: number | null }) {
  const email = input.email?.trim() || undefined;
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error("Adresa de email nu pare corectă.");
  if (input.procent != null && (input.procent < 0 || input.procent > 50)) throw new Error("Comisionul trebuie să fie între 0 și 50%.");
  saveMeta(eventId, (m) => {
    const c = { ...(m.contracts?.[platformId] ?? { procent: 0 }) };
    if (input.procent != null) c.procent = input.procent;
    c.email = email;
    m.contracts = { ...(m.contracts ?? {}), [platformId]: c };
  });
}

/**
 * Vânzări introduse de mână (orice canal, inclusiv vânzarea proprie). Intră ca un raport confirmat, marcat
 * „declarat de organizator”: nu există un document al platformei în spate, deci nu are verificările unui raport citit.
 */
export function addManualSales(eventId: string, platformId: string, user: { email: string }, row: { category: string; tickets: number; price: number; commission: number; date: string }) {
  if (!row.category.trim()) throw new Error("Alege categoria.");
  if (!(row.tickets > 0) || !Number.isInteger(row.tickets)) throw new Error("Numărul de bilete trebuie să fie un număr întreg pozitiv.");
  if (!(row.price >= 0)) throw new Error("Prețul nu e valid.");
  if (!(row.commission >= 0)) throw new Error("Comisionul nu e valid.");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(row.date)) throw new Error("Data vânzării lipsește.");
  const gross = Math.round(row.price * row.tickets * 100) / 100;
  tx((db) => {
    const extraction = {
      metoda: "manual", confidence: 100, rows: 1, note: `introdus de mână de ${user.email} · declarat de organizator`,
      fields: [{ label: "Sursă", value: "declarat de organizator (fără document de la platformă)", sure: true }],
      auto: { confirmat: new Date().toISOString(), motiv: "introdus de organizator" },
    };
    const id = Number(db.prepare("INSERT INTO sales_reports (event_id, platform_id, source_kind, file_path, extraction, status) VALUES (?, ?, 'manual', ?, ?, 'confirmat')")
      .run(eventId, platformId, `vânzări introduse de mână · ${row.category}`, JSON.stringify(extraction)).lastInsertRowid);
    // Moneda: a contractului cu canalul, altfel a evenimentului (prețurile categoriilor sunt în ea).
    const meta = JSON.parse((db.prepare("SELECT meta FROM events WHERE id = ?").get(eventId) as { meta: string } | undefined)?.meta ?? "{}") as EventMeta;
    const currency = meta.contracts?.[platformId]?.moneda ?? meta.currency ?? "RON";
    db.prepare("INSERT INTO sales_lines (report_id, event_id, platform_id, category, unit_price, tickets, gross, commission, sold_on, uncertain, currency) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, '[]', ?)")
      .run(id, eventId, platformId, row.category.trim(), row.price, row.tickets, gross, row.commission, row.date, currency);
  });
}

/** Șablonul CSV pentru orice canal: antet recunoscut de citirea directă (fără AI), câte un rând pe categorie. */
export function csvTemplate(e: EventRow): string {
  const cats = metaOfRow(e).categories ?? [];
  const lines = ["data;eveniment;categorie;pret_unitar;nr_bilete;valoare_bruta;comision"];
  for (const c of cats.length ? cats : [{ name: "Categorie", price: 0 }]) lines.push(`${dateRo(new Date().toISOString())};${e.name};${c.name};${c.price};0;0;0`);
  return `${lines.join("\n")}\n`;
}

// ── Mesaje către toate platformele ──

type Recipient = { platform: string; nume: string; email: string };
function recipientsFor(e: EventRow, platformIds: string[]): { to: Recipient[]; without: string[] } {
  const contracts = metaOfRow(e).contracts ?? {};
  const db = getDb();
  const to: Recipient[] = [], without: string[] = [];
  for (const pid of platformIds) {
    const p = db.prepare("SELECT name, kind, email FROM platforms WHERE id = ?").get(pid) as { name: string; kind: string; email: string | null } | undefined;
    if (!p || p.kind === "proprie") continue;
    const email = contracts[pid]?.email ?? p.email;
    if (email) to.push({ platform: pid, nume: p.name, email }); else without.push(p.name);
  }
  return { to, without };
}

// Trimiterea reală (SMTP) se leagă aici când ieșim din demo; până atunci mesajul rămâne „simulat”, cu destinatarii lui.
function saveMessage(e: EventRow, kind: string, subject: string, body: string, r: { to: Recipient[]; without: string[] }, by: string): number {
  return Number(getDb().prepare("INSERT INTO messages (event_id, kind, subject, body, recipients, without_email, simulated, created_by) VALUES (?, ?, ?, ?, ?, ?, 1, ?)")
    .run(e.id, kind, subject, body, JSON.stringify(r.to), JSON.stringify(r.without), by).lastInsertRowid);
}

/** Cererea de rapoarte: un singur mesaj, de la HubStage, către toate platformele evenimentului care au o adresă. */
export function requestReports(e: EventRow, user: { email: string; name: string }, period: { from: string; to: string }, userId?: number): number {
  const channels = eventChannels(e, userId);
  const r = recipientsFor(e, channels.map((c) => c.id));
  if (!r.to.length && !r.without.length) throw new Error("Evenimentul nu are platforme de ticketing.");
  const org = userId ? organizationOf(userId) : undefined;
  const subject = `Raport de vânzări ${e.name} · ${dateRo(period.from)} – ${dateRo(period.to)}`;
  const body = [
    "Bună ziua,",
    "",
    `Vă rugăm să ne transmiteți raportul de vânzări pentru evenimentul „${e.name}” (${[e.venue, e.city].filter(Boolean).join(", ")}, ${dateRo(e.starts_at)}), ` +
      `pentru perioada ${dateRo(period.from)} – ${dateRo(period.to)}: bilete și încasări pe categorii și comisionul reținut.`,
    "Orice format e bun (PDF, Excel, CSV sau link). Răspunsul ajunge direct la organizator.",
    "",
    `Mulțumim,`,
    `${user.name}${org?.denumire ? `, ${org.denumire}` : ""} · prin HubStage`,
  ].join("\n");
  return saveMessage(e, "cerere_rapoarte", subject, body, r, user.email);
}

export type MessageRow = { id: number; kind: string; subject: string; body: string; recipients: string; without_email: string; simulated: number; created_by: string | null; created_at: string };
export const messagesOf = (eventId: string) => getDb().prepare("SELECT * FROM messages WHERE event_id = ? ORDER BY id DESC").all(eventId) as MessageRow[];

// ── Broker: cerere de ofertă către mai multe platforme, comparare, acceptare ──

export type OfferRow = { id: number; rfq_id: number; platform_id: string; status: string; commission: number | null; buyer_fee: number | null; payout_days: number | null; notes: string | null; simulated: number; contract_file: string | null; name: string };

export function createRfq(e: EventRow, user: { email: string; name: string }, platformIds: string[], note: string, userId?: number): number {
  if (!platformIds.length) throw new Error("Bifează cel puțin o platformă.");
  const cats = metaOfRow(e).categories ?? [];
  const brief = { eveniment: e.name, data: e.starts_at.slice(0, 10), loc: [e.venue, e.city].filter(Boolean).join(", "), capacitate: e.capacity, categorii: cats, nota: note.trim() };
  const r = recipientsFor(e, platformIds);
  // platformele fără adresă primesc oricum cererea (o completăm noi); le păstrăm în listă ca să apară ofertele lor
  const org = userId ? organizationOf(userId) : undefined;
  const subject = `Cerere de ofertă ticketing: ${e.name}, ${dateRo(e.starts_at)}`;
  const body = [
    "Bună ziua,",
    "",
    `${org?.denumire ?? user.name} caută parteneri de ticketing pentru „${e.name}”, ${dateRo(e.starts_at)}, ${brief.loc}${e.capacity ? `, ${lei(e.capacity)} locuri` : ""}.`,
    cats.length ? `Categorii: ${cats.map((c) => `${c.name} ${lei(c.price)} lei (${lei(c.capacity)} locuri)`).join("; ")}.` : "",
    brief.nota ? `Detalii: ${brief.nota}` : "",
    "",
    "Vă rugăm să ne transmiteți oferta: comisionul (% din încasări), taxa plătită de cumpărător pe bilet, termenul de plată a banilor după eveniment și ce includeți (marketing, control acces).",
    "Aceeași cerere a fost trimisă mai multor platforme; ofertele sunt comparate în HubStage.",
    "",
    `Mulțumim, ${user.name} · prin HubStage`,
  ].filter((l, i, a) => l !== "" || a[i - 1] !== "").join("\n");
  return tx((db) => {
    const mid = saveMessage(e, "cerere_oferta", subject, body, r, user.email);
    const id = Number(db.prepare("INSERT INTO rfqs (event_id, brief, message_id, created_by) VALUES (?, ?, ?, ?)").run(e.id, JSON.stringify(brief), mid, user.email).lastInsertRowid);
    for (const pid of platformIds) db.prepare("INSERT OR IGNORE INTO offers (rfq_id, platform_id) VALUES (?, ?)").run(id, pid);
    return id;
  });
}

export function offersOf(eventId: string): { rfq: { id: number; created_at: string; brief: string }; offers: OfferRow[] }[] {
  const db = getDb();
  const rfqs = db.prepare("SELECT id, created_at, brief FROM rfqs WHERE event_id = ? ORDER BY id DESC").all(eventId) as { id: number; created_at: string; brief: string }[];
  return rfqs.map((rfq) => ({
    rfq,
    offers: db.prepare("SELECT o.*, p.name FROM offers o JOIN platforms p ON p.id = o.platform_id WHERE o.rfq_id = ? ORDER BY o.commission IS NULL, o.commission, p.name").all(rfq.id) as OfferRow[],
  }));
}

export function recordOffer(offerId: number, input: { commission: number; buyer_fee: number | null; payout_days: number | null; notes: string }) {
  if (!(input.commission >= 0 && input.commission <= 50)) throw new Error("Comisionul trebuie să fie între 0 și 50%.");
  getDb().prepare("UPDATE offers SET status = 'primita', commission = ?, buyer_fee = ?, payout_days = ?, notes = ?, simulated = 0, updated_at = datetime('now') WHERE id = ? AND status IN ('asteptare','primita')")
    .run(input.commission, input.buyer_fee, input.payout_days, input.notes.trim() || null, offerId);
}

/** Doar în demo: răspunsuri simulate, marcate ca atare (nu sunt oferte reale ale platformelor). */
export function simulateOffers(rfqId: number) {
  if (!demoMode()) throw new Error("Simularea ofertelor e disponibilă doar în modul demo.");
  const db = getDb();
  const rows = db.prepare("SELECT id FROM offers WHERE rfq_id = ? AND status = 'asteptare'").all(rfqId) as { id: number }[];
  rows.forEach(({ id }, i) => {
    const k = (rfqId + i) % 5;
    db.prepare("UPDATE offers SET status = 'primita', commission = ?, buyer_fee = ?, payout_days = ?, notes = ?, simulated = 1, updated_at = datetime('now') WHERE id = ?")
      .run([5.5, 6.5, 7, 4.9, 6][k], [3, 4.5, 0, 2.5, 5][k], [7, 14, 10, 30, 5][k], "ofertă simulată pentru demo", id);
  });
}

/**
 * Oferta acceptată devine contractul evenimentului: comisionul intră în events.meta.contracts (Decontul îl verifică
 * la fiecare plată), platforma intră în canalele evenimentului, iar contractul se generează ca PDF.
 */
export async function acceptOffer(offerId: number, user: { email: string; name: string }, userId?: number): Promise<void> {
  const db = getDb();
  const o = db.prepare("SELECT o.*, p.name, r.event_id FROM offers o JOIN platforms p ON p.id = o.platform_id JOIN rfqs r ON r.id = o.rfq_id WHERE o.id = ?").get(offerId) as (OfferRow & { event_id: string }) | undefined;
  if (!o) throw new Error("Oferta nu există.");
  if (o.status !== "primita" || o.commission == null) throw new Error("Poți accepta doar o ofertă primită, cu comisionul completat.");
  const e = db.prepare("SELECT * FROM events WHERE id = ?").get(o.event_id) as EventRow;
  const org = userId ? organizationOf(userId) : undefined;
  const ref = `contract HubStage nr. ${o.rfq_id}/${o.id}, ${dateRo(new Date().toISOString())}`;
  const pdf = await renderDoc({
    title: `Contract de prestări servicii de ticketing`,
    subtitle: `${ref}${o.simulated ? " · SIMULARE (demo)" : ""}`,
    sections: [
      { rows: [["Organizator", org?.denumire ?? user.name], ["CUI", org?.cui ?? "de completat"], ["Platformă", o.name], ["Eveniment", e.name], ["Data", dateRo(e.starts_at)], ["Loc", [e.venue, e.city].filter(Boolean).join(", ")]] },
      { heading: "Condiții comerciale (din oferta acceptată în HubStage)", rows: [
        ["Comision", `${String(o.commission).replace(".", ",")}% din încasările brute`],
        ["Taxa cumpărătorului", o.buyer_fee != null ? `${String(o.buyer_fee).replace(".", ",")} lei / bilet` : "—"],
        ["Plata banilor", o.payout_days != null ? `în ${o.payout_days} zile de la eveniment` : "—"],
        ["Rapoarte", "săptămânal și la cerere, în orice format, către organizator prin HubStage"],
      ] },
      { paragraphs: ["Platforma reține din încasări doar comisionul de mai sus. Diferențele constatate la decont se semnalează organizatorului și se corectează la plata următoare.", o.notes ? `Alte condiții: ${o.notes}` : ""].filter(Boolean) },
    ],
    signature: { label: "Pentru organizator", name: org?.reprezentant ?? user.name },
  });
  const dir = filingDir(e.id);
  mkdirSync(dir, { recursive: true });
  const file = `contract-${o.platform_id}-${o.id}.pdf`;
  writeFileSync(path.join(dir, file), pdf);
  tx((db) => {
    db.prepare("UPDATE offers SET status = 'acceptata', contract_file = ?, updated_at = datetime('now') WHERE id = ?").run(file, offerId);
    saveMeta(e.id, (m) => {
      m.platforms = [...new Set([...(m.platforms ?? []), o.platform_id])];
      m.contracts = { ...(m.contracts ?? {}), [o.platform_id]: { ...(m.contracts?.[o.platform_id] ?? {}), procent: o.commission!, ref } };
    });
  });
}

export function rejectOffer(offerId: number) {
  getDb().prepare("UPDATE offers SET status = 'respinsa', updated_at = datetime('now') WHERE id = ? AND status IN ('asteptare','primita')").run(offerId);
}
