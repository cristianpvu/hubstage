import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { getDb, json, tx } from "./db.ts";
import type { EventRow } from "./events.ts";
import type { EventMeta } from "./calc/sales.ts";
import { filingDir } from "./filings/plan.ts";
import { renderDoc } from "./filings/pdf.ts";
import { organizationOf } from "./company.ts";
import { dateRo, lei, money, num1 } from "../components/format.ts";
import { t } from "../i18n.ts";
import { demoMode } from "./demo-mode.ts";
import { avgDelay, payoutLabel, redFlags, type Party, type PayoutMode, type Terms } from "./calc/broker.ts";

// Canalele de vânzare ale unui eveniment, fără nicio dependență externă:
//   - orice platformă: din catalog, una adăugată de organizator (doar numele) sau vânzarea proprie (casă, site, intrare);
//   - vânzările intră prin rapoarte (orice format), prin șablonul CSV sau introduse de mână („declarat de organizator”);
//   - un singur mesaj de la HubStage către toate platformele evenimentului (cererea de rapoarte);
//   - brokerul: un brief trimis deodată mai multor platforme, ofertele comparate, iar oferta acceptată devine contractul
//     evenimentului (comisionul intră în Decont, unde e verificat la fiecare plată).

export type Channel = { id: string; name: string; color: string | null; kind: "platforma" | "proprie"; owner_id: number | null; email: string | null };

/** Tipurile de vânzare proprie; numele canalului se scrie în limba în care e creat. */
export const OWN_KINDS = ["casa", "site", "intrare", "invitatii"] as const;
export const ownKindName = (k: string) => ({
  casa: t("Casa de bilete", "Box office"), site: t("Site propriu", "Own website"), intrare: t("Bilete la intrare", "Door sales"), invitatii: t("Invitații / protocol", "Guest list"),
})[k] ?? k;

const metaOfRow = (e: EventRow) => json<EventMeta>(e.meta, {});
export function saveMeta(eventId: string, f: (m: EventMeta) => void) {
  const db = getDb();
  const e = db.prepare("SELECT meta FROM events WHERE id = ?").get(eventId) as { meta: string } | undefined;
  if (!e) throw new Error(t("Evenimentul nu există.", "The event doesn't exist."));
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
    if (name.length < 2) throw new Error(t("Scrie numele platformei sau al canalului.", "Enter the platform or channel name."));
    const existing = db.prepare("SELECT id FROM platforms WHERE lower(name) = lower(?) AND (owner_id IS NULL OR owner_id = ?)").get(name, userId) as { id: string } | undefined;
    id = existing?.id ?? `${slug(name) || "canal"}-${userId}-${Date.now().toString(36).slice(-4)}`;
    if (!existing) {
      const n = (db.prepare("SELECT COUNT(*) n FROM platforms").get() as { n: number }).n;
      db.prepare("INSERT INTO platforms (id, name, color, kind, owner_id, email) VALUES (?, ?, ?, ?, ?, ?)")
        .run(id, name, COLORS[n % COLORS.length], input.kind ?? "platforma", userId, input.email?.trim() || null);
    }
  } else if (!db.prepare("SELECT 1 FROM platforms WHERE id = ?").get(id)) throw new Error(t("Platforma nu există.", "The platform doesn't exist."));
  saveMeta(eventId, (m) => { m.platforms = [...new Set([...(m.platforms ?? []), id])]; });
  return id;
}

export function removeChannel(eventId: string, platformId: string) {
  if (getDb().prepare("SELECT 1 FROM sales_reports WHERE event_id = ? AND platform_id = ? AND status = 'confirmat'").get(eventId, platformId)) {
    throw new Error(t("Canalul are vânzări confirmate; nu îl putem scoate din eveniment.", "This channel has confirmed sales, so it can't be removed from the event."));
  }
  saveMeta(eventId, (m) => { m.platforms = (m.platforms ?? []).filter((p) => p !== platformId); });
}

/** Contactul și comisionul din contract pentru un canal al evenimentului (introduse de organizator). */
export function saveChannelTerms(eventId: string, platformId: string, input: { email?: string; procent?: number | null }) {
  const email = input.email?.trim() || undefined;
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error(t("Adresa de email nu pare corectă.", "That email address doesn't look right."));
  if (input.procent != null && (input.procent < 0 || input.procent > 50)) throw new Error(t("Comisionul trebuie să fie între 0 și 50%.", "The commission must be between 0 and 50%."));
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
  if (!row.category.trim()) throw new Error(t("Alege categoria.", "Choose a category."));
  if (!(row.tickets > 0) || !Number.isInteger(row.tickets)) throw new Error(t("Numărul de bilete trebuie să fie un număr întreg pozitiv.", "The number of tickets must be a whole positive number."));
  if (!(row.price >= 0)) throw new Error(t("Prețul nu e valid.", "The price isn't valid."));
  if (!(row.commission >= 0)) throw new Error(t("Comisionul nu e valid.", "The commission isn't valid."));
  if (!/^\d{4}-\d{2}-\d{2}$/.test(row.date)) throw new Error(t("Alege data vânzării.", "Choose the sale date."));
  const gross = Math.round(row.price * row.tickets * 100) / 100;
  tx((db) => {
    const extraction = {
      metoda: "manual", confidence: 100, rows: 1,
      note: `introdus de mână de ${user.email} · declarat de organizator`, note_en: `entered manually by ${user.email} · declared by the organizer`,
      fields: [{
        key: "sursa", label: "Sursă", value: "declarat de organizator (fără document de la platformă)", sure: true,
        en: { label: "Source", value: "declared by the organizer (no platform document)" },
      }],
      auto: { confirmat: new Date().toISOString(), motiv: "introdus de organizator" },
    };
    const id = Number(db.prepare("INSERT INTO sales_reports (event_id, platform_id, source_kind, file_path, extraction, status) VALUES (?, ?, 'manual', ?, ?, 'confirmat')")
      .run(eventId, platformId, `${t("vânzări introduse de mână", "manual sales")} · ${row.category}`, JSON.stringify(extraction)).lastInsertRowid);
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
  const d = new Date().toISOString().slice(0, 10);
  for (const c of cats.length ? cats : [{ name: t("Categorie", "Category"), price: 0 }]) lines.push(`${d.slice(8, 10)}.${d.slice(5, 7)}.${d.slice(0, 4)};${e.name};${c.name};${c.price};0;0;0`);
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

// Mesajul se pregătește aici, cu destinatarii lui, și se trimite din clientul de email al organizatorului (pagina îl
// deschide gata completat). `simulated` = 1: nu a plecat prin HubStage.
function saveMessage(e: EventRow, kind: string, subject: string, body: string, r: { to: Recipient[]; without: string[] }, by: string): number {
  return Number(getDb().prepare("INSERT INTO messages (event_id, kind, subject, body, recipients, without_email, simulated, created_by) VALUES (?, ?, ?, ?, ?, ?, 1, ?)")
    .run(e.id, kind, subject, body, JSON.stringify(r.to), JSON.stringify(r.without), by).lastInsertRowid);
}

/** Cererea de rapoarte: un singur mesaj, de la HubStage, către toate platformele evenimentului care au o adresă. */
export function requestReports(e: EventRow, user: { email: string; name: string }, period: { from: string; to: string }, userId?: number): number {
  const channels = eventChannels(e, userId);
  const r = recipientsFor(e, channels.map((c) => c.id));
  if (!r.to.length && !r.without.length) throw new Error(t("Evenimentul nu are platforme de ticketing.", "The event has no ticketing platforms."));
  if (!/^\d{4}-\d{2}-\d{2}$/.test(period.from) || !/^\d{4}-\d{2}-\d{2}$/.test(period.to) || period.from > period.to) throw new Error(t("Alege o perioadă validă.", "Choose a valid period."));
  const org = userId ? organizationOf(userId) : undefined;
  const where = [e.venue, e.city].filter(Boolean).join(", ");
  const subject = t(`Raport de vânzări ${e.name} · ${dateRo(period.from)} – ${dateRo(period.to)}`, `Sales report ${e.name} · ${dateRo(period.from)} – ${dateRo(period.to)}`);
  const body = [
    t("Bună ziua,", "Hello,"),
    "",
    t(`Vă rugăm să ne transmiteți raportul de vânzări pentru evenimentul „${e.name}” (${where}, ${dateRo(e.starts_at)}), pentru perioada ${dateRo(period.from)} – ${dateRo(period.to)}: bilete și încasări pe categorii și comisionul reținut.`,
      `Please send us the sales report for “${e.name}” (${where}, ${dateRo(e.starts_at)}) for ${dateRo(period.from)} – ${dateRo(period.to)}: tickets and revenue per category, and the commission withheld.`),
    t("Orice format e bun (PDF, Excel, CSV sau link).", "Any format works (PDF, Excel, CSV or a link)."),
    "",
    t("Mulțumim,", "Thank you,"),
    `${user.name}${org?.denumire ? `, ${org.denumire}` : ""}`,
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
  if (!platformIds.length) throw new Error(t("Bifează cel puțin o platformă.", "Tick at least one platform."));
  const cats = metaOfRow(e).categories ?? [];
  const brief = { eveniment: e.name, data: e.starts_at.slice(0, 10), loc: [e.venue, e.city].filter(Boolean).join(", "), capacitate: e.capacity, categorii: cats, nota: note.trim() };
  const r = recipientsFor(e, platformIds);
  // platformele fără adresă primesc oricum cererea (o completăm noi); le păstrăm în listă ca să apară ofertele lor
  const org = userId ? organizationOf(userId) : undefined;
  const cur = metaOfRow(e).currency ?? "RON";
  const subject = t(`Cerere de ofertă ticketing: ${e.name}, ${dateRo(e.starts_at)}`, `Ticketing request for proposal: ${e.name}, ${dateRo(e.starts_at)}`);
  const body = [
    t("Bună ziua,", "Hello,"),
    "",
    t(`${org?.denumire ?? user.name} caută parteneri de ticketing pentru „${e.name}”, ${dateRo(e.starts_at)}, ${brief.loc}${e.capacity ? `, ${lei(e.capacity)} locuri` : ""}.`,
      `${org?.denumire ?? user.name} is looking for ticketing partners for “${e.name}”, ${dateRo(e.starts_at)}, ${brief.loc}${e.capacity ? `, ${lei(e.capacity)} capacity` : ""}.`),
    cats.length ? t(`Categorii: ${cats.map((c) => `${c.name} ${money(c.price, cur)} (${lei(c.capacity)} locuri)`).join("; ")}.`, `Categories: ${cats.map((c) => `${c.name} ${money(c.price, cur)} (${lei(c.capacity)} seats)`).join("; ")}.`) : "",
    brief.nota ? t(`Detalii: ${brief.nota}`, `Details: ${brief.nota}`) : "",
    "",
    t("Vă rugăm să ne transmiteți oferta: comisionul (% din încasări), taxa plătită de cumpărător pe bilet, termenul de plată a banilor după eveniment și ce includeți (marketing, control acces).",
      "Please send your offer: commission (% of revenue), the buyer fee per ticket, when the money is paid out after the event, and what's included (marketing, access control)."),
    t("Aceeași cerere a fost trimisă mai multor platforme.", "The same request has been sent to several platforms."),
    "",
    t(`Mulțumim, ${user.name}`, `Thank you, ${user.name}`),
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
  if (!(input.commission >= 0 && input.commission <= 50)) throw new Error(t("Comisionul trebuie să fie între 0 și 50%.", "The commission must be between 0 and 50%."));
  for (const [k, v, max] of [[t("rabat", "rebate"), input.rebate_pct, 50], [t("exclusivitate", "exclusivity"), input.exclusivity_pct, 100], [t("durată", "term"), input.term_years, 20]] as const) {
    if (v != null && !(v >= 0 && v <= max)) throw new Error(t(`Valoare invalidă pentru ${k}.`, `Invalid value for ${k}.`));
  }
  if (input.advance != null && !(input.advance >= 0)) throw new Error(t("Avansul trebuie să fie o sumă pozitivă.", "The advance must be a positive amount."));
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

/** Datele demo: răspunsuri variate ale platformelor la o cerere de ofertă (folosit doar de seed-ul demo). */
export function simulateOffers(rfqId: number) {
  if (!demoMode()) return;
  const db = getDb();
  const rows = db.prepare("SELECT id FROM offers WHERE rfq_id = ? AND status = 'asteptare'").all(rfqId) as { id: number }[];
  // Profiluri variate: una corectă și rapidă, una cu plăți săptămânale, una ieftină în aparență dar plină de
  // clauze de risc și cu avans, una cu taxa pe bilet suportată de organizator și rabat, una cu plata târzie.
  const P: OfferInput[] = [
    { commission: 5.5, buyer_fee: 3, fee_payer: "cumparator", payout_mode: "dupa_eveniment", payout_days: 7, rebate_pct: 0, exclusivity_pct: 0, term_years: 1, auto_renew: false, refund_liability: "platforma", chargeback: "platforma", data_export: true, segregated: true, notes: "" },
    { commission: 6.5, buyer_fee: 4.5, fee_payer: "cumparator", payout_mode: "saptamanal", payout_days: 3, rebate_pct: 0, exclusivity_pct: 50, term_years: 2, auto_renew: false, refund_liability: "impartit", chargeback: "platforma", data_export: true, segregated: true, notes: "" },
    { commission: 3.9, buyer_fee: 6, fee_payer: "cumparator", payout_mode: "dupa_eveniment", payout_days: 45, advance: 50000, advance_recoup: "din_vanzari", exclusivity_pct: 100, term_years: 5, auto_renew: true, refund_liability: "organizator", chargeback: "organizator", data_export: false, segregated: false, notes: "" },
    { commission: 7, buyer_fee: 2.5, fee_payer: "organizator", payout_mode: "lunar", payout_days: 10, rebate_pct: 1.5, exclusivity_pct: 0, term_years: 3, auto_renew: false, refund_liability: "platforma", chargeback: "impartit", data_export: true, segregated: true, notes: "" },
    { commission: 6, buyer_fee: 5, fee_payer: "cumparator", payout_mode: "dupa_eveniment", payout_days: 30, rebate_pct: 2, exclusivity_pct: 80, term_years: 3, auto_renew: false, refund_liability: "platforma", chargeback: "platforma", data_export: true, segregated: false, notes: "" },
  ];
  rows.forEach(({ id }, i) => saveOffer(id, P[(rfqId - 1 + i) % P.length], 0));
}

/**
 * Oferta acceptată devine contractul evenimentului: comisionul intră în events.meta.contracts (Decontul îl verifică
 * la fiecare plată), platforma intră în canalele evenimentului, iar contractul se generează ca PDF.
 */
export async function acceptOffer(offerId: number, user: { email: string; name: string }, userId?: number): Promise<void> {
  const db = getDb();
  const o = db.prepare("SELECT o.*, p.name, r.event_id FROM offers o JOIN platforms p ON p.id = o.platform_id JOIN rfqs r ON r.id = o.rfq_id WHERE o.id = ?").get(offerId) as (OfferRow & { event_id: string }) | undefined;
  if (!o) throw new Error(t("Oferta nu există.", "The offer doesn't exist."));
  if (o.status !== "primita" || o.commission == null) throw new Error(t("Poți accepta doar o ofertă primită, cu comisionul completat.", "You can only accept a received offer with its commission filled in."));
  const e = db.prepare("SELECT * FROM events WHERE id = ?").get(o.event_id) as EventRow;
  const org = userId ? organizationOf(userId) : undefined;
  const cur = metaOfRow(e).currency ?? "RON";
  const ref = t(`contract nr. ${o.rfq_id}/${o.id}, ${dateRo(new Date().toISOString())}`, `contract no. ${o.rfq_id}/${o.id}, ${dateRo(new Date().toISOString())}`);
  const pdf = await renderDoc({
    title: t("Contract de prestări servicii de ticketing", "Ticketing services agreement"),
    subtitle: ref,
    sections: [
      { rows: [
        [t("Organizator", "Organizer"), org?.denumire ?? user.name], [t("CUI", "Tax ID"), org?.cui ?? t("de completat", "to be completed")], [t("Platformă", "Platform"), o.name],
        [t("Eveniment", "Event"), e.name], [t("Data", "Date"), dateRo(e.starts_at)], [t("Loc", "Venue"), [e.venue, e.city].filter(Boolean).join(", ")],
      ] },
      { heading: t("Condiții comerciale (din oferta acceptată)", "Commercial terms (from the accepted offer)"), rows: [
        [t("Comision", "Commission"), t(`${num1(o.commission!)}% din încasările brute`, `${num1(o.commission!)}% of gross revenue`)],
        [t("Taxa cumpărătorului", "Buyer fee"), o.buyer_fee != null ? t(`${money(o.buyer_fee, cur, true)} / bilet`, `${money(o.buyer_fee, cur, true)} per ticket`) : "—"],
        [t("Plata banilor", "Payout"), payoutLabel(termsOf(o))],
        ...(o.rebate_pct ? [[t("Rabat", "Rebate"), t(`${num1(o.rebate_pct)}% din încasări, returnat organizatorului`, `${num1(o.rebate_pct)}% of revenue, returned to the organizer`)] as [string, string]] : []),
        ...(o.advance ? [[t("Avans", "Advance"), t(`${money(o.advance, cur)}, recuperat ${o.advance_recoup === "dupa_eveniment" ? "la decontul final" : "din vânzări"}`, `${money(o.advance, cur)}, recouped ${o.advance_recoup === "dupa_eveniment" ? "at final settlement" : "from sales"}`)] as [string, string]] : []),
        ...(o.exclusivity_pct != null ? [[t("Exclusivitate", "Exclusivity"), o.exclusivity_pct ? t(`${o.exclusivity_pct}% din bilete`, `${o.exclusivity_pct}% of tickets`) : t("fără", "none")] as [string, string]] : []),
        ...(o.term_years != null ? [[t("Durata", "Term"), t(`${o.term_years} ${o.term_years === 1 ? "an" : "ani"}${o.auto_renew ? ", cu reînnoire automată" : ", fără reînnoire automată"}`, `${o.term_years} ${o.term_years === 1 ? "year" : "years"}${o.auto_renew ? ", auto-renewing" : ", no auto-renewal"}`)] as [string, string]] : []),
        ...(o.segregated != null ? [[t("Banii din bilete", "Ticket money"), o.segregated ? t("într-un cont separat (escrow)", "held in a separate (escrow) account") : t("în contul platformei", "in the platform's own account")] as [string, string]] : []),
        ...(o.refund_liability ? [[t("Retururi la anulare", "Refunds on cancellation"), ({ platforma: t("le face platforma", "handled by the platform"), organizator: t("le face organizatorul", "handled by the organizer"), impartit: t("împărțite", "shared") } as Record<string, string>)[o.refund_liability] ?? o.refund_liability] as [string, string]] : []),
        ...(o.data_export != null ? [[t("Datele cumpărătorilor", "Buyer data"), o.data_export ? t("export disponibil organizatorului", "exportable by the organizer") : t("rămân la platformă", "kept by the platform")] as [string, string]] : []),
        [t("Rapoarte", "Reports"), t("săptămânal și la cerere, în orice format, către organizator", "weekly and on request, in any format, to the organizer")],
      ] },
      { paragraphs: [
        t("Platforma reține din încasări doar comisionul de mai sus. Diferențele constatate la decont se semnalează organizatorului și se corectează la plata următoare.",
          "The platform withholds only the commission above. Any difference found at settlement is reported to the organizer and corrected in the next payout."),
        o.notes ? t(`Alte condiții: ${o.notes}`, `Other terms: ${o.notes}`) : "",
      ].filter(Boolean) },
    ],
    signature: { label: t("Pentru organizator", "For the organizer"), name: org?.reprezentant ?? user.name },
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
  if (!o || o.status !== "primita") throw new Error(t("Poți cere contraofertă doar pentru o ofertă primită.", "You can only counter a received offer."));
  const e = db.prepare("SELECT * FROM events WHERE id = ?").get(o.event_id) as EventRow;
  const others = (db.prepare("SELECT o.*, p.name FROM offers o JOIN platforms p ON p.id = o.platform_id WHERE o.rfq_id = ? AND o.id != ? AND o.status = 'primita'").all(o.rfq_id, offerId) as OfferRow[]);
  const tm = termsOf(o);
  const flags = redFlags(tm);
  const asks: string[] = flags.map((f) => `• ${f.titlu}: ${f.contraclauza}`);
  const minCom = others.filter((x) => x.commission != null).sort((a, b2) => a.commission! - b2.commission!)[0];
  if (minCom && tm.commission != null && minCom.commission! < tm.commission) asks.push(t(`• Comision: avem o ofertă de ${num1(minCom.commission!)}%; vă rugăm să vă aliniați.`, `• Commission: we have an offer at ${num1(minCom.commission!)}%; please match it.`));
  const fast = others.map((x) => ({ x, d: avgDelay(termsOf(x), 60) })).sort((a, b2) => a.d - b2.d)[0];
  if (fast && fast.d < avgDelay(tm, 60)) asks.push(t(`• Plata banilor: avem o ofertă cu plata ${payoutLabel(termsOf(fast.x))}; vă rugăm o plată cel puțin la fel de rapidă.`, `• Payout: we have an offer paying ${payoutLabel(termsOf(fast.x))}; please pay at least as fast.`));
  if (!asks.length) throw new Error(t("Oferta nu are clauze de schimbat și e deja cea mai bună la comision și plată.", "This offer has nothing to change and is already the best on commission and payout."));
  const org = userId ? organizationOf(userId) : undefined;
  const subject = t(`Contraofertă ticketing: ${e.name}, ${dateRo(e.starts_at)}`, `Ticketing counter-offer: ${e.name}, ${dateRo(e.starts_at)}`);
  const body = [
    t("Bună ziua,", "Hello,"), "",
    t(`Vă mulțumim pentru oferta pentru „${e.name}”. Suntem interesați să lucrăm împreună dacă puteți ajusta următoarele:`, `Thank you for your offer for “${e.name}”. We'd like to work together if you can adjust the following:`), "",
    ...asks, "",
    t("Restul condițiilor din oferta dumneavoastră rămân neschimbate. Așteptăm varianta revizuită.", "Everything else in your offer stays as it is. We look forward to the revised version."), "",
    t(`Mulțumim, ${org?.denumire ?? user.name}`, `Thank you, ${org?.denumire ?? user.name}`),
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
