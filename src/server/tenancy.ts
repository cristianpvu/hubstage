import { cpSync, existsSync, rmSync } from "node:fs";
import { randomBytes } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import { filingDir } from "./filings/plan.ts";

// Fiecare eveniment și fiecare contact aparțin unui cont. Bazele de dinainte aveau date fără proprietar (evenimente cu
// owner_id NULL, public de marketing cu owner_id 0) pe care le vedea oricine. claimSharedData le împarte: primul cont
// existent păstrează originalele (cu aceleași id-uri, deci linkurile publice rămân valabile), iar fiecare alt cont primește
// o copie completă. Nimic nu se șterge. Rulează de câte ori vrei: după prima rulare nu mai găsește date fără proprietar.

type Row = Record<string, unknown>;

const cols = (db: DatabaseSync, table: string) => (db.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[]).map((c) => c.name);

/** Copiază rânduri, cu coloanele schimbate de `patch`; întoarce maparea id vechi → id nou. */
function copyRows(db: DatabaseSync, table: string, rows: Row[], patch: (r: Row) => Row | null): Map<number, number> {
  const out = new Map<number, number>();
  if (!rows.length) return out;
  const names = cols(db, table).filter((c) => c !== "id");
  const ins = db.prepare(`INSERT INTO ${table} (${names.join(", ")}) VALUES (${names.map(() => "?").join(", ")})`);
  for (const r of rows) {
    const p = patch(r);
    if (!p) continue;
    const v = { ...r, ...p };
    const res = ins.run(...names.map((n) => (v[n] ?? null) as never));
    if (typeof r.id === "number") out.set(r.id, Number(res.lastInsertRowid));
  }
  return out;
}

const all = (db: DatabaseSync, sql: string, ...args: unknown[]) => db.prepare(sql).all(...(args as never[])) as Row[];

/** Copia unui eveniment, cu tot ce ține de el, în contul `owner`. Întoarce id-ul copiei. */
function copyEvent(db: DatabaseSync, eventId: string, owner: number): string {
  const e = db.prepare("SELECT * FROM events WHERE id = ?").get(eventId) as Row;
  let id = `${eventId}-u${owner}`;
  for (let n = 2; db.prepare("SELECT 1 FROM events WHERE id = ?").get(id); n++) id = `${eventId}-u${owner}-${n}`;
  const names = cols(db, "events");
  db.prepare(`INSERT INTO events (${names.join(", ")}) VALUES (${names.map(() => "?").join(", ")})`)
    .run(...names.map((n) => (n === "id" ? id : n === "owner_id" ? owner : e[n] ?? null) as never));

  const ev = (r: Row) => ({ ...r, event_id: id });
  const messages = copyRows(db, "messages", all(db, "SELECT * FROM messages WHERE event_id = ?", eventId), ev);
  const reports = copyRows(db, "sales_reports", all(db, "SELECT * FROM sales_reports WHERE event_id = ?", eventId), ev);
  copyRows(db, "sales_lines", all(db, "SELECT * FROM sales_lines WHERE event_id = ?", eventId), (r) => ({ event_id: id, report_id: reports.get(r.report_id as number) ?? null }));
  copyRows(db, "payouts", all(db, "SELECT * FROM payouts WHERE event_id = ?", eventId), (r) => ({ event_id: id, report_id: r.report_id == null ? null : reports.get(r.report_id as number) ?? null }));
  const filings = copyRows(db, "filings", all(db, "SELECT * FROM filings WHERE event_id = ?", eventId), ev);
  if (filings.size) copyRows(db, "payments", all(db, `SELECT * FROM payments WHERE filing_id IN (${[...filings.keys()].join(",")})`), (r) => ({ filing_id: filings.get(r.filing_id as number) }));
  const rfqs = copyRows(db, "rfqs", all(db, "SELECT * FROM rfqs WHERE event_id = ?", eventId), (r) => ({ event_id: id, message_id: r.message_id == null ? null : messages.get(r.message_id as number) ?? null }));
  if (rfqs.size) copyRows(db, "offers", all(db, `SELECT * FROM offers WHERE rfq_id IN (${[...rfqs.keys()].join(",")})`), (r) => ({ rfq_id: rfqs.get(r.rfq_id as number) }));
  copyRows(db, "installment_plans", all(db, "SELECT * FROM installment_plans WHERE event_id = ?", eventId), ev);
  copyRows(db, "artist_engagements", all(db, "SELECT * FROM artist_engagements WHERE event_id = ?", eventId), ev);
  // Documentele generate pentru depuneri stau pe disc, în dosarul evenimentului.
  if (existsSync(filingDir(eventId))) cpSync(filingDir(eventId), filingDir(id), { recursive: true });
  return id;
}

/** Publicul de marketing fără proprietar (owner_id 0), copiat în contul `owner`; evenimentele se traduc prin `events`. */
function copyAudience(db: DatabaseSync, owner: number, events: Map<string, string>) {
  const evOf = (x: unknown) => (x == null ? null : events.get(String(x)) ?? null);
  const contacts = copyRows(db, "contacts", all(db, "SELECT * FROM contacts WHERE owner_id = 0"), () => ({ owner_id: owner }));
  const imports = copyRows(db, "audience_imports", all(db, "SELECT * FROM audience_imports WHERE owner_id = 0"), (r) => (evOf(r.event_id) ? { owner_id: owner, event_id: evOf(r.event_id) } : null));
  if (contacts.size) {
    copyRows(db, "contact_orders", all(db, "SELECT o.* FROM contact_orders o JOIN contacts c ON c.id = o.contact_id WHERE c.owner_id = 0"), (r) =>
      evOf(r.event_id) ? { contact_id: contacts.get(r.contact_id as number), event_id: evOf(r.event_id), import_id: r.import_id == null ? null : imports.get(r.import_id as number) ?? null } : null);
  }
  const links = copyRows(db, "tracking_links", all(db, "SELECT * FROM tracking_links WHERE owner_id = 0"), (r) =>
    ({ owner_id: owner, event_id: evOf(r.event_id), code: randomBytes(6).toString("hex").slice(0, 10) }));
  if (links.size) copyRows(db, "link_clicks", all(db, `SELECT * FROM link_clicks WHERE link_id IN (${[...links.keys()].join(",")})`), (r) => ({ link_id: links.get(r.link_id as number) }));
  copyRows(db, "segments", all(db, "SELECT * FROM segments WHERE owner_id = 0"), () => ({ owner_id: owner }));
  copyRows(db, "campaigns", all(db, "SELECT * FROM campaigns WHERE owner_id = 0"), (r) =>
    ({ owner_id: owner, event_id: evOf(r.event_id), link_id: r.link_id == null ? null : links.get(r.link_id as number) ?? null }));
}

/**
 * Împarte datele fără proprietar între conturile existente (în afară de `skip`, ex. contul demo, care are datele lui).
 * Întoarce câte evenimente și câte conturi au primit date.
 */
export function claimSharedData(db: DatabaseSync, skip: number[] = []): { events: number; users: number; copies: number } {
  const shared = (db.prepare("SELECT id FROM events WHERE owner_id IS NULL ORDER BY starts_at").all() as { id: string }[]).map((r) => r.id);
  const audience = (db.prepare("SELECT COUNT(*) n FROM contacts WHERE owner_id = 0").get() as { n: number }).n
    + (db.prepare("SELECT COUNT(*) n FROM tracking_links WHERE owner_id = 0").get() as { n: number }).n
    + (db.prepare("SELECT COUNT(*) n FROM segments WHERE owner_id = 0").get() as { n: number }).n
    + (db.prepare("SELECT COUNT(*) n FROM campaigns WHERE owner_id = 0").get() as { n: number }).n;
  const users = (db.prepare("SELECT id FROM users ORDER BY id").all() as { id: number }[]).map((u) => u.id).filter((id) => !skip.includes(id));
  if ((!shared.length && !audience) || !users.length) return { events: 0, users: 0, copies: 0 };

  const [first, ...others] = users;
  let copies = 0;
  db.exec("BEGIN");
  try {
    // Copiile întâi (din originalele încă neatinse), apoi originalele trec la primul cont.
    for (const owner of others) {
      const map = new Map<string, string>();
      for (const id of shared) { map.set(id, copyEvent(db, id, owner)); copies++; }
      // Comenzile din public se leagă doar de evenimentele împărțite acum (copiile lor).
      copyAudience(db, owner, map);
    }
    for (const id of shared) db.prepare("UPDATE events SET owner_id = ? WHERE id = ?").run(first, id);
    for (const t of ["contacts", "audience_imports", "tracking_links", "segments", "campaigns"]) db.prepare(`UPDATE ${t} SET owner_id = ? WHERE owner_id = 0`).run(first);
    db.exec("COMMIT");
  } catch (e) {
    db.exec("ROLLBACK");
    throw e;
  }
  return { events: shared.length, users: users.length, copies };
}

/** Șterge tot ce ține de un cont: evenimentele lui cu toate datele, publicul, canalele proprii. Doar pentru contul demo. */
export function wipeOwnerData(db: DatabaseSync, owner: number) {
  const ids = (db.prepare("SELECT id FROM events WHERE owner_id = ?").all(owner) as { id: string }[]).map((r) => r.id);
  const q = (sql: string, ...a: unknown[]) => db.prepare(sql).run(...(a as never[]));
  for (const id of ids) {
    q("DELETE FROM payments WHERE filing_id IN (SELECT id FROM filings WHERE event_id = ?)", id);
    q("DELETE FROM offers WHERE rfq_id IN (SELECT id FROM rfqs WHERE event_id = ?)", id);
    for (const t of ["sales_lines", "payouts", "filings", "rfqs", "messages", "installment_plans", "artist_engagements", "legal_answers"]) q(`DELETE FROM ${t} WHERE event_id = ?`, id);
    q("DELETE FROM sales_reports WHERE event_id = ?", id);
    if (existsSync(filingDir(id))) rmSync(filingDir(id), { recursive: true, force: true });
  }
  q("DELETE FROM link_clicks WHERE link_id IN (SELECT id FROM tracking_links WHERE owner_id = ?)", owner);
  q("DELETE FROM campaigns WHERE owner_id = ?", owner);
  q("DELETE FROM tracking_links WHERE owner_id = ?", owner);
  q("DELETE FROM contact_orders WHERE contact_id IN (SELECT id FROM contacts WHERE owner_id = ?)", owner);
  for (const t of ["contacts", "audience_imports", "segments"]) q(`DELETE FROM ${t} WHERE owner_id = ?`, owner);
  // Rămășițe din alte conturi legate de evenimentele șterse (nu ar trebui să existe, dar cheile străine le-ar bloca).
  for (const id of ids) {
    q("DELETE FROM contact_orders WHERE event_id = ?", id);
    q("UPDATE tracking_links SET event_id = NULL WHERE event_id = ?", id);
    q("UPDATE campaigns SET event_id = NULL WHERE event_id = ?", id);
  }
  q("DELETE FROM events WHERE owner_id = ?", owner);
  q("DELETE FROM platforms WHERE owner_id = ?", owner);
}
