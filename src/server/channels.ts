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
import { avgDelay, payoutLabel, redFlags, type Party, type PayoutMode, type Terms } from "./calc/broker.ts";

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

export type OfferRow = {
  id: number; rfq_id: number; platform_id: string; status: string; commission: number | null; buyer_fee: number | null; payout_days: number | null;
  notes: string | null; simulated: number; contract_file: string | null; name: string;
  payout_mode: string | null; fee_payer: string | null; rebate_pct: number | null; advance: number | null; advance_recoup: string | null;
  exclusivity_pct: number | null; term_years: number | null; auto_renew: number | null; refund_liability: string | null; chargeback: string | null;
  data_export: number | null; segregated: number | null; countered_at: string | null;
};

const bool = (v: number | null) => (v == null ? null : v === 1);
/** Condițiile unei oferte, în forma pe care o calculează brokerul (src/server/calc/broker.ts). */
export function termsOf(o: OfferRow): Terms {
  return {
    commission: o.commission, buyer_fee: o.buyer_fee, fee_payer: (o.fee_payer as Terms["fee_payer"]) ?? null,
    payout_mode: (o.payout_mode as PayoutMode) ?? null, payout_days: o.payout_days, rebate_pct: o.rebate_pct, advance: o.advance,
    advance_recoup: (o.advance_recoup as Terms["advance_recoup"]) ?? null, exclusivity_pct: o.exclusivity_pct, term_years: o.term_years,
    auto_renew: bool(o.auto_renew), refund_liability: (o.refund_liability as Party) ?? null, chargeback: (o.chargeback as Party) ?? null,
    data_export: bool(o.data_export), segregated: bool(o.segregated),
  };
}

/** Condițiile introduse de organizator pentru o ofertă (din formular); câmpurile goale rămân nespecificate. */
export type OfferInput = { commission: number; buyer_fee: number | null; payout_days: number | null; notes: string } & Partial<Omit<Terms, "commission" | "buyer_fee" | "payout_days">>;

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

export function recordOffer(offerId: number, input: OfferInput) {
  if (!(input.commission >= 0 && input.commission <= 50)) throw new Error("Comisionul trebuie să fie între 0 și 50%.");
  for (const [k, v, max] of [["rabatul", input.rebate_pct, 50], ["exclusivitatea", input.exclusivity_pct, 100], ["durata", input.term_years, 20]] as const) {
    if (v != null && !(v >= 0 && v <= max)) throw new Error(`Valoare invalidă pentru ${k}.`);
  }
  if (input.advance != null && !(input.advance >= 0)) throw new Error("Avansul trebuie să fie o sumă pozitivă.");
  saveOffer(offerId, input, 0);
}

const b = (v: boolean | null | undefined) => (v == null ? null : v ? 1 : 0);
function saveOffer(offerId: number, i: OfferInput, simulated: 0 | 1) {
  getDb().prepare(
    `UPDATE offers SET status = 'primita', commission = ?, buyer_fee = ?, payout_days = ?, notes = ?, simulated = ?, payout_mode = ?, fee_payer = ?,
       rebate_pct = ?, advance = ?, advance_recoup = ?, exclusivity_pct = ?, term_years = ?, auto_renew = ?, refund_liability = ?, chargeback = ?,
       data_export = ?, segregated = ?, updated_at = datetime('now') WHERE id = ? AND status IN ('asteptare','primita')`,
  ).run(
    i.commission, i.buyer_fee, i.payout_days, i.notes.trim() || null, simulated, i.payout_mode ?? null, i.fee_payer ?? null,
    i.rebate_pct ?? null, i.advance ?? null, i.advance ? i.advance_recoup ?? "din_vanzari" : null, i.exclusivity_pct ?? null, i.term_years ?? null,
    b(i.auto_renew), i.refund_liability ?? null, i.chargeback ?? null, b(i.data_export), b(i.segregated), offerId,
  );
}

/** Doar în demo: răspunsuri simulate, marcate ca atare (nu sunt oferte reale ale platformelor). */
export function simulateOffers(rfqId: number) {
  if (!demoMode()) throw new Error("Simularea ofertelor e disponibilă doar în modul demo.");
  const db = getDb();
  const rows = db.prepare("SELECT id FROM offers WHERE rfq_id = ? AND status = 'asteptare'").all(rfqId) as { id: number }[];
  // Profiluri fictive, variate: una corectă și rapidă, una cu plăți săptămânale, una ieftină în aparență dar plină de
  // clauze de risc și cu avans, una cu taxa pe bilet suportată de organizator și rabat, una cu plata târzie.
  const P: OfferInput[] = [
    { commission: 5.5, buyer_fee: 3, fee_payer: "cumparator", payout_mode: "dupa_eveniment", payout_days: 7, rebate_pct: 0, exclusivity_pct: 0, term_years: 1, auto_renew: false, refund_liability: "platforma", chargeback: "platforma", data_export: true, segregated: true, notes: "ofertă simulată pentru demo · control acces inclus" },
    { commission: 6.5, buyer_fee: 4.5, fee_payer: "cumparator", payout_mode: "saptamanal", payout_days: 3, rebate_pct: 0, exclusivity_pct: 50, term_years: 2, auto_renew: false, refund_liability: "impartit", chargeback: "platforma", data_export: true, segregated: true, notes: "ofertă simulată pentru demo · campanie pe newsletterul platformei" },
    { commission: 3.9, buyer_fee: 6, fee_payer: "cumparator", payout_mode: "dupa_eveniment", payout_days: 45, advance: 50000, advance_recoup: "din_vanzari", exclusivity_pct: 100, term_years: 5, auto_renew: true, refund_liability: "organizator", chargeback: "organizator", data_export: false, segregated: false, notes: "ofertă simulată pentru demo · avans la semnare" },
    { commission: 7, buyer_fee: 2.5, fee_payer: "organizator", payout_mode: "lunar", payout_days: 10, rebate_pct: 1.5, exclusivity_pct: 0, term_years: 3, auto_renew: false, refund_liability: "platforma", chargeback: "impartit", data_export: true, segregated: true, notes: "ofertă simulată pentru demo · rabat la volum" },
    { commission: 6, buyer_fee: 5, fee_payer: "cumparator", payout_mode: "dupa_eveniment", payout_days: 30, rebate_pct: 2, exclusivity_pct: 80, term_years: 3, auto_renew: false, refund_liability: "platforma", chargeback: "platforma", data_export: true, segregated: false, notes: "ofertă simulată pentru demo" },
  ];
  rows.forEach(({ id }, i) => saveOffer(id, P[(rfqId - 1 + i) % P.length], 1));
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
        ["Plata banilor", payoutLabel(termsOf(o))],
        ...(o.rebate_pct ? [["Rabat", `${String(o.rebate_pct).replace(".", ",")}% din încasări, returnat organizatorului`] as [string, string]] : []),
        ...(o.advance ? [["Avans", `${lei(o.advance)} lei, recuperat ${o.advance_recoup === "dupa_eveniment" ? "la decontul final" : "din vânzări"}`] as [string, string]] : []),
        ...(o.exclusivity_pct != null ? [["Exclusivitate", o.exclusivity_pct ? `${o.exclusivity_pct}% din bilete` : "fără"] as [string, string]] : []),
        ...(o.term_years != null ? [["Durata", `${o.term_years} ${o.term_years === 1 ? "an" : "ani"}${o.auto_renew ? ", cu reînnoire automată" : ", fără reînnoire automată"}`] as [string, string]] : []),
        ...(o.segregated != null ? [["Banii din bilete", o.segregated ? "într-un cont separat (escrow)" : "în contul platformei"] as [string, string]] : []),
        ...(o.refund_liability ? [["Retururi la anulare", { platforma: "le face platforma", organizator: "le face organizatorul", impartit: "împărțite" }[o.refund_liability] ?? o.refund_liability] as [string, string]] : []),
        ...(o.data_export != null ? [["Datele cumpărătorilor", o.data_export ? "export disponibil organizatorului" : "rămân la platformă"] as [string, string]] : []),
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
      // Termenul de plată și avansul ajung și în ecranul Bani (prognoza contului).
      const plata = (o.payout_mode ?? "dupa_eveniment") === "dupa_eveniment" && o.payout_days != null ? { plata_zile: o.payout_days } : {};
      m.contracts = { ...(m.contracts ?? {}), [o.platform_id]: { ...(m.contracts?.[o.platform_id] ?? {}), procent: o.commission!, ref, ...plata, ...(o.advance ? { avans: o.advance } : {}) } };
    });
  });
}

/**
 * Contraoferta: un email (simulat în demo) către platformă, cu clauzele de schimbat și cu cele mai bune condiții primite
 * de la celelalte platforme pentru același eveniment (fără să le numim prețurile exact, doar condițiile).
 */
export function draftCounter(offerId: number, user: { email: string; name: string }, userId?: number): number {
  const db = getDb();
  const o = db.prepare("SELECT o.*, p.name, r.event_id FROM offers o JOIN platforms p ON p.id = o.platform_id JOIN rfqs r ON r.id = o.rfq_id WHERE o.id = ?").get(offerId) as (OfferRow & { event_id: string }) | undefined;
  if (!o || o.status !== "primita") throw new Error("Poți cere contraofertă doar pentru o ofertă primită.");
  const e = db.prepare("SELECT * FROM events WHERE id = ?").get(o.event_id) as EventRow;
  const others = (db.prepare("SELECT o.*, p.name FROM offers o JOIN platforms p ON p.id = o.platform_id WHERE o.rfq_id = ? AND o.id != ? AND o.status = 'primita'").all(o.rfq_id, offerId) as OfferRow[]);
  const t = termsOf(o);
  const flags = redFlags(t);
  const asks: string[] = flags.map((f) => `• ${f.titlu}: ${f.contraclauza}`);
  const minCom = others.filter((x) => x.commission != null).sort((a, b2) => a.commission! - b2.commission!)[0];
  if (minCom && t.commission != null && minCom.commission! < t.commission) asks.push(`• Comision: avem o ofertă de ${String(minCom.commission).replace(".", ",")}%; vă rugăm să vă aliniați.`);
  const fast = others.map((x) => ({ x, d: avgDelay(termsOf(x), 60) })).sort((a, b2) => a.d - b2.d)[0];
  if (fast && fast.d < avgDelay(t, 60)) asks.push(`• Plata banilor: avem o ofertă cu plata ${payoutLabel(termsOf(fast.x))}; vă rugăm o plată cel puțin la fel de rapidă.`);
  if (!asks.length) throw new Error("Oferta nu are clauze de schimbat și e deja cea mai bună la comision și plată.");
  const org = userId ? organizationOf(userId) : undefined;
  const subject = `Contraofertă ticketing: ${e.name}, ${dateRo(e.starts_at)}`;
  const body = [
    "Bună ziua,", "",
    `Vă mulțumim pentru oferta pentru „${e.name}”. Suntem interesați să lucrăm împreună dacă puteți ajusta următoarele:`, "",
    ...asks, "",
    "Restul condițiilor din oferta dumneavoastră rămân neschimbate. Așteptăm varianta revizuită.", "",
    `Mulțumim, ${org?.denumire ?? user.name} · prin HubStage`,
  ].join("\n");
  return tx((d) => {
    const mid = saveMessage(e, "contraoferta", subject, body, recipientsFor(e, [o.platform_id]), user.email);
    d.prepare("UPDATE offers SET countered_at = datetime('now') WHERE id = ?").run(offerId);
    return mid;
  });
}

export function rejectOffer(offerId: number) {
  getDb().prepare("UPDATE offers SET status = 'respinsa', updated_at = datetime('now') WHERE id = ? AND status IN ('asteptare','primita')").run(offerId);
}
