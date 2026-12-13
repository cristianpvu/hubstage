import { randomBytes } from "node:crypto";
import ExcelJS from "exceljs";
import { getDb, json, tx } from "./db.ts";
import { kvGet, kvSet } from "./kv.ts";
import { parseNum } from "./ingest/extract.ts";
import { t } from "../i18n.ts";

// Marketing: publicul organizatorului adunat din exporturile tuturor platformelor (un contact = un email, oricâte
// platforme), segmente, newslettere (simulate în demo, doar către cei cu consimțământ), linkuri de tracking proprii
// (/l/<cod>), pixelii configurați o singură dată și atribuirea vânzărilor pe surse. Nimic nu depinde de un serviciu
// extern: importul e un fișier, linkurile și clicurile sunt la noi, pixelii sunt doar ID-uri pe care le dăm platformelor.

const norm = (s: string) => s.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase().replace(/[^a-z0-9@._+-]+/g, " ").trim();
export const normEmail = (s: string) => s.trim().toLowerCase().replace(/^mailto:/, "");
const validEmail = (s: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s);

/** Ce vede un utilizator: contactele lui și datele demo (owner 0). */
const OWN = "owner_id IN (0, ?)";

// ── Import: citirea fișierului și maparea automată a coloanelor ──

export const FIELDS = {
  email: "Email", prenume: "Prenume", nume: "Nume", nume_complet: "Nume complet", telefon: "Telefon", oras: "Oraș",
  consimtamant: "Consimțământ marketing", comanda: "Nr. comandă", categorie: "Categorie", cantitate: "Bilete", suma: "Sumă",
  data: "Data comenzii", utm_source: "utm_source", utm_medium: "utm_medium", utm_campaign: "utm_campaign", promo: "Cod promo",
} as const;
export type Field = keyof typeof FIELDS;
const FIELDS_EN: Record<Field, string> = {
  email: "Email", prenume: "First name", nume: "Last name", nume_complet: "Full name", telefon: "Phone", oras: "City",
  consimtamant: "Marketing consent", comanda: "Order no.", categorie: "Category", cantitate: "Tickets", suma: "Amount",
  data: "Order date", utm_source: "utm_source", utm_medium: "utm_medium", utm_campaign: "utm_campaign", promo: "Promo code",
};
export const fieldLabel = (f: Field) => t(FIELDS[f], FIELDS_EN[f]);

// Antete în română, engleză și germană, cum apar în exporturile platformelor. Ordinea contează: câmpurile specifice întâi.
const HEAD: [Field, RegExp][] = [
  ["email", /^(e ?mail|email address|adresa de email|adresa email|e mail adresse|mail)$/],
  ["utm_source", /^(utm ?source|utm_source|sursa utm|source)$/],
  ["utm_medium", /^(utm ?medium|utm_medium|medium)$/],
  ["utm_campaign", /^(utm ?campaign|utm_campaign|campanie|campaign|kampagne)$/],
  ["promo", /^(cod promo|cod promotional|cod reducere|voucher|promo ?code|discount code|coupon|gutschein ?code|rabattcode)$/],
  ["consimtamant", /(consim|newsletter|opt ?in|marketing|gdpr|einwilligung|consent|abonat)/],
  ["comanda", /^(nr ?comanda|numar comanda|comanda|id comanda|order ?(id|no|number|nr)?|bestell ?(nr|nummer)?|cod comanda)$/],
  ["prenume", /^(prenume|first ?name|vorname|given name)$/],
  ["nume", /^(nume de familie|last ?name|nachname|surname|family name)$/],
  ["nume_complet", /^(nume|nume complet|name|full name|client|cumparator|kunde|customer)$/],
  ["telefon", /^(telefon|tel|phone|mobile|mobil|telefonnummer)$/],
  ["oras", /^(oras|localitate|city|stadt|ort|town)$/],
  ["categorie", /^(categorie|categoria|tip bilet|ticket ?type|kategorie|preiskategorie|category)$/],
  ["cantitate", /^(bilete|nr bilete|cantitate|qty|quantity|tickets|anzahl|buc)$/],
  ["suma", /^(suma|total|valoare|amount|betrag|pret total|total platit|gross|umsatz)$/],
  ["data", /^(data|data comenzii|data achizitiei|date|order date|datum|bestelldatum|purchase date)$/],
];

export type Mapping = Partial<Record<Field, number>>;

/** Textul unui export: CSV (; , sau tab) sau XLSX (prima foaie cu date). */
export async function fileToText(name: string, buf: Buffer): Promise<string> {
  const ext = name.split(".").pop()?.toLowerCase();
  if (ext === "xlsx") {
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buf as unknown as ArrayBuffer);
    const ws = wb.worksheets.find((w) => w.rowCount > 1) ?? wb.worksheets[0];
    const rows: string[] = [];
    ws?.eachRow((row) => rows.push((row.values as unknown[]).slice(1).map((v) => {
      if (v == null) return "";
      if (v instanceof Date) return v.toISOString().slice(0, 10);
      if (typeof v === "object" && "text" in (v as object)) return String((v as { text: unknown }).text); // hyperlink (mailto)
      if (typeof v === "object" && "result" in (v as object)) return String((v as { result: unknown }).result);
      return String(v).replace(/;/g, ",");
    }).join(";")));
    return rows.join("\n");
  }
  if (ext === "csv" || ext === "txt" || !ext) return buf.toString("utf8").replace(/^﻿/, "");
  throw new Error(t("Importul acceptă CSV sau XLSX (exportul de cumpărători al platformei).", "Import accepts CSV or XLSX (the platform's buyer export)."));
}

export function splitRows(text: string): string[][] {
  const lines = text.replace(/\r/g, "").split("\n").filter((l) => l.trim());
  if (!lines.length) return [];
  const sep = [";", "\t", ","].map((s) => [s, lines[0].split(s).length] as const).sort((a, b) => b[1] - a[1])[0][0];
  return lines.map((l) => (sep === "," ? l.split(/,(?=(?:[^"]*"[^"]*")*[^"]*$)/) : l.split(sep)).map((c) => c.replace(/^"|"$/g, "").replace(/""/g, '"').trim()));
}

/** Maparea automată: fiecare câmp ia cel mult o coloană; dacă nu e antet de email, căutăm coloana cu adrese. */
export function autoMap(rows: string[][]): { header: number; mapping: Mapping } {
  const scan = rows.slice(0, 10);
  let header = scan.findIndex((r) => r.some((c) => HEAD[0][1].test(norm(c))));
  if (header < 0) header = 0;
  const head = (rows[header] ?? []).map((c) => norm(c));
  const taken = new Set<number>();
  const mapping: Mapping = {};
  for (const [f, re] of HEAD) {
    const i = head.findIndex((c, j) => !taken.has(j) && re.test(c));
    if (i >= 0) { mapping[f] = i; taken.add(i); }
  }
  if (mapping.email == null) {
    const sample = rows.slice(header + 1, header + 20);
    const i = head.findIndex((_, j) => !taken.has(j) && sample.filter((r) => validEmail(normEmail(r[j] ?? ""))).length >= Math.max(1, sample.length / 2));
    if (i >= 0) mapping.email = i;
  }
  return { header, mapping };
}

const YES = /^(da|yes|ja|y|x|1|true|adevarat|opt ?in|abonat|subscribed|accept(at)?|✓|✔)$/;
export const parseConsent = (s: string) => YES.test(norm(s));

function isoDate(s: string): string | null {
  const t = s.trim();
  let m = t.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  m = t.match(/^(\d{1,2})[./-](\d{1,2})[./-](\d{4})/);
  if (m) return `${m[3]}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}`;
  return null;
}

export type ImportResult = { randuri: number; noi: number; existente: number; comenzi: number; sarite: number; faraConsimtamant: number; motive: string[] };

/**
 * Importă cumpărătorii unui export. Dedupe pe email normalizat (la nivelul organizatorului, peste platforme):
 * un contact existent primește doar comanda nouă; consimțământul dat o dată rămâne (nu îl retrage alt export).
 */
export function importAudience(o: { owner: number; eventId: string; platformId: string | null; rows: string[][]; header: number; mapping: Mapping; importId?: number; demo?: boolean }): ImportResult {
  const m = o.mapping;
  if (m.email == null) throw new Error(t("Alege coloana cu emailul: fără ea nu putem uni cumpărătorii între platforme.", "Choose the email column: without it we can't match buyers across platforms."));
  const res: ImportResult = { randuri: 0, noi: 0, existente: 0, comenzi: 0, sarite: 0, faraConsimtamant: 0, motive: [] };
  const get = (r: string[], f: Field) => (m[f] != null ? (r[m[f]!] ?? "").trim() : "");
  return tx((db) => {
    const find = db.prepare("SELECT id, consent FROM contacts WHERE owner_id = ? AND email = ?");
    const ins = db.prepare("INSERT INTO contacts (owner_id, email, first_name, last_name, phone, city, consent, consent_source, demo) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)");
    const upd = db.prepare(
      `UPDATE contacts SET first_name = COALESCE(first_name, ?), last_name = COALESCE(last_name, ?), phone = COALESCE(phone, ?), city = COALESCE(city, ?),
       consent = MAX(consent, ?), consent_source = CASE WHEN consent = 0 AND ? = 1 THEN ? ELSE consent_source END, updated_at = datetime('now') WHERE id = ?`,
    );
    const ord = db.prepare(
      `INSERT INTO contact_orders (contact_id, event_id, platform_id, order_ref, category, tickets, amount, ordered_on, utm_source, utm_medium, utm_campaign, promo_code, import_id, demo)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    const dupOrder = db.prepare("SELECT 1 FROM contact_orders WHERE contact_id = ? AND event_id = ? AND COALESCE(platform_id,'') = ? AND order_ref = ?");
    const source = o.platformId ?? "import";
    for (const r of o.rows.slice(o.header + 1)) {
      if (!r.some((c) => c)) continue;
      res.randuri++;
      const email = normEmail(get(r, "email"));
      if (!validEmail(email)) { res.sarite++; if (res.motive.length < 5) res.motive.push(t(`rândul ${res.randuri}: email lipsă sau greșit`, `row ${res.randuri}: missing or invalid email`)); continue; }
      let first = get(r, "prenume") || null, last = get(r, "nume") || null;
      const full = get(r, "nume_complet");
      if (!first && !last && full) { const p = full.split(/\s+/); first = p[0] ?? null; last = p.slice(1).join(" ") || null; }
      const consent = m.consimtamant != null && parseConsent(get(r, "consimtamant")) ? 1 : 0;
      if (!consent) res.faraConsimtamant++;
      const ex = find.get(o.owner, email) as { id: number; consent: number } | undefined;
      let id: number;
      if (ex) { upd.run(first, last, get(r, "telefon") || null, get(r, "oras") || null, consent, consent, source, ex.id); id = ex.id; res.existente++; }
      else { id = Number(ins.run(o.owner, email, first, last, get(r, "telefon") || null, get(r, "oras") || null, consent, consent ? source : null, o.demo ? 1 : 0).lastInsertRowid); res.noi++; }
      const ref = get(r, "comanda") || null;
      if (ref && dupOrder.get(id, o.eventId, o.platformId ?? "", ref)) continue;
      const qty = parseNum(get(r, "cantitate")) ?? 1;
      ord.run(id, o.eventId, o.platformId, ref, get(r, "categorie") || null, Math.max(1, Math.round(qty)), parseNum(get(r, "suma")) ?? 0,
        isoDate(get(r, "data")), get(r, "utm_source").toLowerCase() || null, get(r, "utm_medium").toLowerCase() || null, get(r, "utm_campaign") || null,
        get(r, "promo").toUpperCase() || null, o.importId ?? null, o.demo ? 1 : 0);
      res.comenzi++;
    }
    return res;
  });
}

export function startImport(owner: number, eventId: string, platformId: string | null, fileName: string, text: string): number {
  if (text.length > 8_000_000) throw new Error(t("Fișierul e prea mare (peste 8 MB de text).", "The file is too large (over 8 MB of text)."));
  const rows = splitRows(text);
  if (rows.length < 2) throw new Error(t("Fișierul nu are rânduri de cumpărători.", "The file has no buyer rows."));
  const { mapping } = autoMap(rows);
  return Number(getDb().prepare("INSERT INTO audience_imports (owner_id, event_id, platform_id, file_name, raw, mapping) VALUES (?, ?, ?, ?, ?, ?)")
    .run(owner, eventId, platformId, fileName, text, JSON.stringify(mapping)).lastInsertRowid);
}

export type ImportRow = { id: number; owner_id: number; event_id: string; platform_id: string | null; file_name: string | null; raw: string | null; mapping: string; status: string; result: string | null; created_at: string };
export function getImport(id: number, owner: number): ImportRow | undefined {
  return getDb().prepare(`SELECT * FROM audience_imports WHERE id = ? AND ${OWN}`).get(id, owner) as ImportRow | undefined;
}
export function importsOf(eventId: string, owner: number): ImportRow[] {
  return getDb().prepare(`SELECT id, owner_id, event_id, platform_id, file_name, NULL raw, mapping, status, result, created_at FROM audience_imports WHERE event_id = ? AND ${OWN} AND status = 'importat' ORDER BY id DESC LIMIT 10`).all(eventId, owner) as ImportRow[];
}

export function confirmImport(id: number, owner: number, mapping: Mapping): ImportResult {
  const imp = getImport(id, owner);
  if (!imp || imp.status !== "previzualizare" || !imp.raw) throw new Error(t("Importul nu mai există sau a fost deja făcut.", "This import no longer exists or is already done."));
  const rows = splitRows(imp.raw);
  const { header } = autoMap(rows);
  const res = importAudience({ owner: imp.owner_id, eventId: imp.event_id, platformId: imp.platform_id, rows, header, mapping, importId: id });
  getDb().prepare("UPDATE audience_imports SET status = 'importat', raw = NULL, mapping = ?, result = ? WHERE id = ?").run(JSON.stringify(mapping), JSON.stringify(res), id);
  return res;
}

// ── Profiluri și segmente ──

export type Profile = {
  id: number; email: string; first_name: string | null; last_name: string | null; city: string | null; consent: number;
  events: string[]; platforms: string[]; categories: string[]; spend: number; orders: number; tickets: number; last: string | null; first: string | null;
  sources: string[];
};

/** Toate contactele vizibile, cu ce au cumpărat (pe evenimente, platforme, categorii, surse). */
export function profiles(owner: number): Profile[] {
  const db = getDb();
  const cs = db.prepare(`SELECT id, email, first_name, last_name, city, consent FROM contacts WHERE ${OWN}`).all(owner) as Omit<Profile, "events" | "platforms" | "categories" | "spend" | "orders" | "tickets" | "last" | "first" | "sources">[];
  const os = db.prepare(`SELECT o.contact_id, o.event_id, o.platform_id, o.category, o.amount, o.tickets, o.ordered_on, o.utm_source FROM contact_orders o JOIN contacts c ON c.id = o.contact_id WHERE c.${OWN}`)
    .all(owner) as { contact_id: number; event_id: string; platform_id: string | null; category: string | null; amount: number; tickets: number; ordered_on: string | null; utm_source: string | null }[];
  const by = new Map<number, typeof os>();
  for (const o of os) { const a = by.get(o.contact_id); if (a) a.push(o); else by.set(o.contact_id, [o]); }
  return cs.map((c) => {
    const mine = by.get(c.id) ?? [];
    const dates = mine.map((o) => o.ordered_on).filter((d): d is string => !!d).sort();
    return {
      ...c,
      events: [...new Set(mine.map((o) => o.event_id))],
      platforms: [...new Set(mine.map((o) => o.platform_id).filter((p): p is string => !!p))],
      categories: [...new Set(mine.map((o) => o.category).filter((p): p is string => !!p))],
      sources: [...new Set(mine.map((o) => o.utm_source).filter((p): p is string => !!p))],
      spend: mine.reduce((a, o) => a + o.amount, 0), orders: mine.length, tickets: mine.reduce((a, o) => a + o.tickets, 0),
      last: dates.at(-1) ?? null, first: dates[0] ?? null,
    };
  });
}

export type Filters = {
  eveniment?: string; platforma?: string; oras?: string; categorie?: string; sursa?: string;
  minCheltuit?: number; minEvenimente?: number; ultimeleZile?: number; consimtamant?: "da" | "nu";
  /** Au cumpărat la `faraEveniment`? Pentru „au venit anul trecut, n-au luat încă bilet”. */
  faraEveniment?: string;
};

/** Filtrele dintr-un formular / URL (valorile goale sunt ignorate). */
export function filtersFrom(get: (k: string) => string | null | undefined): Filters {
  const s = (k: string) => (get(k) ?? "").trim() || undefined;
  const n = (k: string) => { const v = Number(s(k)?.replace(",", ".")); return Number.isFinite(v) && v > 0 ? v : undefined; };
  const c = s("consimtamant");
  return {
    eveniment: s("eveniment"), platforma: s("platforma"), oras: s("oras"), categorie: s("categorie"), sursa: s("sursa"),
    minCheltuit: n("minCheltuit"), minEvenimente: n("minEvenimente"), ultimeleZile: n("ultimeleZile"),
    consimtamant: c === "da" || c === "nu" ? c : undefined, faraEveniment: s("faraEveniment"),
  };
}

export function applyFilters(ps: Profile[], f: Filters, now: string): Profile[] {
  const since = f.ultimeleZile ? new Date(Date.parse(now) - f.ultimeleZile * 86400000).toISOString().slice(0, 10) : null;
  const city = f.oras ? norm(f.oras) : null;
  const cat = f.categorie ? norm(f.categorie) : null;
  return ps.filter((p) =>
    (!f.eveniment || p.events.includes(f.eveniment)) &&
    (!f.faraEveniment || !p.events.includes(f.faraEveniment)) &&
    (!f.platforma || p.platforms.includes(f.platforma)) &&
    (!city || norm(p.city ?? "") === city) &&
    (!cat || p.categories.some((c) => norm(c).includes(cat))) &&
    (!f.sursa || p.sources.includes(f.sursa)) &&
    (!f.minCheltuit || p.spend >= f.minCheltuit) &&
    (!f.minEvenimente || p.events.length >= f.minEvenimente) &&
    (!since || (p.last != null && p.last >= since)) &&
    (!f.consimtamant || (f.consimtamant === "da" ? p.consent === 1 : p.consent === 0)));
}

/** Descrierea omenească a unui segment: „au fost la Jazz · VIP · ≥ 300 lei”. */
export function describe(f: Filters, eventName: (id: string) => string): string {
  const out: string[] = [];
  if (f.eveniment) out.push(t(`au cumpărat la ${eventName(f.eveniment)}`, `bought for ${eventName(f.eveniment)}`));
  if (f.faraEveniment) out.push(t(`fără bilet la ${eventName(f.faraEveniment)}`, `no ticket for ${eventName(f.faraEveniment)}`));
  if (f.platforma) out.push(t(`prin ${f.platforma}`, `via ${f.platforma}`));
  if (f.oras) out.push(t(`din ${f.oras}`, `from ${f.oras}`));
  if (f.categorie) out.push(t(`categoria ${f.categorie}`, `category ${f.categorie}`));
  if (f.sursa) out.push(t(`veniți din ${f.sursa}`, `came from ${f.sursa}`));
  if (f.minCheltuit) out.push(t(`au cheltuit ≥ ${f.minCheltuit} lei`, `spent ≥ ${f.minCheltuit} RON`));
  if (f.minEvenimente) out.push(t(`la ≥ ${f.minEvenimente} evenimente`, `at ≥ ${f.minEvenimente} events`));
  if (f.ultimeleZile) out.push(t(`au cumpărat în ultimele ${f.ultimeleZile} zile`, `bought in the last ${f.ultimeleZile} days`));
  if (f.consimtamant) out.push(f.consimtamant === "da" ? t("cu consimțământ", "with consent") : t("fără consimțământ", "without consent"));
  return out.length ? out.join(" · ") : t("tot publicul", "whole audience");
}

export type Segment = { id: number; owner_id: number; name: string; filters: Filters };
export function segments(owner: number): Segment[] {
  return (getDb().prepare(`SELECT id, owner_id, name, filters FROM segments WHERE ${OWN} ORDER BY id`).all(owner) as { id: number; owner_id: number; name: string; filters: string }[])
    .map((s) => ({ ...s, filters: json<Filters>(s.filters, {}) }));
}
export function saveSegment(owner: number, name: string, f: Filters): number {
  const n = name.trim().slice(0, 60);
  if (n.length < 2) throw new Error(t("Dă un nume segmentului.", "Give the segment a name."));
  return Number(getDb().prepare("INSERT INTO segments (owner_id, name, filters) VALUES (?, ?, ?)").run(owner, n, JSON.stringify(f)).lastInsertRowid);
}
export function deleteSegment(owner: number, id: number) {
  getDb().prepare("DELETE FROM segments WHERE id = ? AND owner_id = ?").run(id, owner);
}

export function addContact(owner: number, c: { email: string; prenume?: string; nume?: string; oras?: string; consent: boolean; eventId?: string }) {
  const email = normEmail(c.email);
  if (!validEmail(email)) throw new Error(t("Adresa de email nu e validă.", "That email address isn't valid."));
  const rows = [["email", "prenume", "nume", "oras", "consimtamant"], [email, c.prenume ?? "", c.nume ?? "", c.oras ?? "", c.consent ? "da" : "nu"]];
  if (c.eventId) return importAudience({ owner, eventId: c.eventId, platformId: null, rows, header: 0, mapping: { email: 0, prenume: 1, nume: 2, oras: 3, consimtamant: 4 } });
  getDb().prepare("INSERT INTO contacts (owner_id, email, first_name, last_name, city, consent, consent_source) VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT(owner_id, email) DO UPDATE SET consent = MAX(consent, excluded.consent)")
    .run(owner, email, c.prenume || null, c.nume || null, c.oras || null, c.consent ? 1 : 0, c.consent ? "adăugat manual" : null);
}

// ── Linkuri de tracking ──

export type LinkRow = { id: number; owner_id: number; event_id: string | null; code: string; label: string; target: string; utm_source: string | null; utm_medium: string | null; utm_campaign: string | null; spend: number | null; clicks: number; created_at: string };

const slug = (s: string) => s.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40);

export function createLink(owner: number, l: { eventId?: string | null; label: string; target: string; source: string; medium?: string; campaign?: string; spend?: number | null }): LinkRow {
  let url: URL;
  try { url = new URL(l.target.trim()); } catch { throw new Error(t("Linkul de bilete nu e o adresă validă (https://…).", "The ticket link isn't a valid address (https://…).")); }
  if (!/^https?:$/.test(url.protocol)) throw new Error(t("Linkul de bilete trebuie să înceapă cu http:// sau https://", "The ticket link must start with http:// or https://"));
  const label = l.label.trim().slice(0, 80);
  if (label.length < 2) throw new Error(t("Dă un nume linkului (ex. „Story Instagram”).", "Give the link a name (e.g. “Instagram story”)."));
  const source = slug(l.source) || "hubstage";
  const code = randomBytes(4).toString("base64url").replace(/[-_]/g, "x").slice(0, 6).toLowerCase();
  const id = Number(getDb().prepare("INSERT INTO tracking_links (owner_id, event_id, code, label, target, utm_source, utm_medium, utm_campaign, spend) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)")
    .run(owner, l.eventId ?? null, code, label, url.toString(), source, slug(l.medium ?? "") || "social", slug(l.campaign ?? "") || slug(label), l.spend ?? null).lastInsertRowid);
  return links(owner).find((x) => x.id === id)!;
}

export function links(owner: number, eventId?: string): LinkRow[] {
  return getDb().prepare(
    `SELECT t.*, (SELECT COUNT(*) FROM link_clicks c WHERE c.link_id = t.id) clicks FROM tracking_links t WHERE t.${OWN} ${eventId ? "AND t.event_id = ?" : ""} ORDER BY t.id DESC`,
  ).all(...(eventId ? [owner, eventId] : [owner])) as LinkRow[];
}

export function setLinkSpend(owner: number, id: number, spend: number | null) {
  if (spend != null && (!Number.isFinite(spend) || spend < 0)) throw new Error(t("Bugetul trebuie să fie o sumă pozitivă.", "The budget must be a positive amount."));
  getDb().prepare(`UPDATE tracking_links SET spend = ? WHERE id = ? AND ${OWN}`).run(spend, id, owner);
}

/** Adresa finală a unui link: pagina de bilete cu UTM-urile adăugate (fără să le strice pe cele existente). */
export function destination(l: Pick<LinkRow, "target" | "utm_source" | "utm_medium" | "utm_campaign">): string {
  const u = new URL(l.target);
  if (l.utm_source && !u.searchParams.has("utm_source")) u.searchParams.set("utm_source", l.utm_source);
  if (l.utm_medium && !u.searchParams.has("utm_medium")) u.searchParams.set("utm_medium", l.utm_medium);
  if (l.utm_campaign && !u.searchParams.has("utm_campaign")) u.searchParams.set("utm_campaign", l.utm_campaign);
  return u.toString();
}

/** Clicul pe /l/<cod>: îl numărăm (ora și site-ul de proveniență, nimic despre persoană) și întoarcem destinația. */
export function hit(code: string, referrer: string | null): string | null {
  const db = getDb();
  const l = db.prepare("SELECT id, target, utm_source, utm_medium, utm_campaign FROM tracking_links WHERE code = ?").get(code) as (Pick<LinkRow, "id" | "target" | "utm_source" | "utm_medium" | "utm_campaign">) | undefined;
  if (!l) return null;
  let host: string | null = null;
  try { host = referrer ? new URL(referrer).hostname.slice(0, 120) : null; } catch { host = null; }
  db.prepare("INSERT INTO link_clicks (link_id, referrer_host) VALUES (?, ?)").run(l.id, host);
  return destination(l);
}

// ── Atribuire ──

export type AttrRow = { key: string; source: string; medium: string | null; campaign: string | null; clicks: number; orders: number; tickets: number; revenue: number; spend: number | null; conv: number | null; rpc: number | null; roas: number | null; cpt: number | null };

/**
 * Vânzările pe surse: comenzile importate (utm_source / utm_campaign din exporturi) unite cu clicurile pe linkurile
 * HubStage cu aceeași campanie. Codurile promo apar separat (o comandă fără utm, dar cu cod, e atribuită codului).
 */
export function attribution(owner: number, eventId?: string): { rows: AttrRow[]; promo: { code: string; orders: number; tickets: number; revenue: number }[]; unattributed: { orders: number; revenue: number } } {
  const db = getDb();
  const ev = eventId ? "AND o.event_id = ?" : "";
  const args = eventId ? [owner, eventId] : [owner];
  const os = db.prepare(`SELECT o.utm_source s, o.utm_medium m, o.utm_campaign c, o.promo_code p, o.tickets t, o.amount a FROM contact_orders o JOIN contacts k ON k.id = o.contact_id WHERE k.${OWN} ${ev}`)
    .all(...args) as { s: string | null; m: string | null; c: string | null; p: string | null; t: number; a: number }[];
  const ls = links(owner, eventId);
  const map = new Map<string, AttrRow>();
  const row = (source: string, medium: string | null, campaign: string | null) => {
    const key = `${source}|${campaign ?? ""}`;
    let r = map.get(key);
    if (!r) { r = { key, source, medium, campaign, clicks: 0, orders: 0, tickets: 0, revenue: 0, spend: null, conv: null, rpc: null, roas: null, cpt: null }; map.set(key, r); }
    return r;
  };
  const promo = new Map<string, { code: string; orders: number; tickets: number; revenue: number }>();
  const unattributed = { orders: 0, revenue: 0 };
  for (const o of os) {
    if (o.s) { const r = row(o.s, o.m, o.c); r.orders++; r.tickets += o.t; r.revenue += o.a; }
    else if (!o.p) { unattributed.orders++; unattributed.revenue += o.a; }
    if (o.p) { const p = promo.get(o.p) ?? { code: o.p, orders: 0, tickets: 0, revenue: 0 }; p.orders++; p.tickets += o.t; p.revenue += o.a; promo.set(o.p, p); }
  }
  for (const l of ls) {
    const r = row(l.utm_source ?? "hubstage", l.utm_medium, l.utm_campaign);
    r.clicks += l.clicks;
    if (l.spend != null) r.spend = (r.spend ?? 0) + l.spend;
  }
  const rows = [...map.values()].map((r) => ({
    ...r,
    conv: r.clicks ? r.orders / r.clicks : null,
    rpc: r.clicks ? r.revenue / r.clicks : null,
    roas: r.spend ? r.revenue / r.spend : null,
    cpt: r.spend && r.tickets ? r.spend / r.tickets : null,
  })).sort((a, b) => b.revenue - a.revenue || b.clicks - a.clicks);
  return { rows, promo: [...promo.values()].sort((a, b) => b.revenue - a.revenue), unattributed };
}

// ── Campanii ──

export type CampaignRow = { id: number; owner_id: number; event_id: string | null; subject: string; body: string; filters: string; segment_name: string | null; status: string; scheduled_for: string | null; sent_at: string | null; recipients: number; excluded: number; link_id: number | null; simulated: number; created_at: string; clicks: number; code: string | null };

export function campaigns(owner: number, eventId?: string): CampaignRow[] {
  return getDb().prepare(
    `SELECT c.*, (SELECT COUNT(*) FROM link_clicks k WHERE k.link_id = c.link_id) clicks, t.code FROM campaigns c LEFT JOIN tracking_links t ON t.id = c.link_id
     WHERE c.${OWN} ${eventId ? "AND c.event_id = ?" : ""} ORDER BY c.id DESC`,
  ).all(...(eventId ? [owner, eventId] : [owner])) as CampaignRow[];
}

/** Îmbinarea câmpurilor: {prenume} {eveniment} {link}. Un prenume lipsă devine un salut neutru. */
export function render(body: string, v: { prenume?: string | null; eveniment?: string; link?: string }): string {
  return body
    .replace(/\{prenume\}/g, v.prenume?.trim() || t("prietene", "there"))
    .replace(/\{eveniment\}/g, v.eveniment ?? "")
    .replace(/\{link\}/g, v.link ?? "");
}

/**
 * Trimite (sau programează) o campanie: destinatarii = segmentul ∩ consimțământ. Fiecare campanie primește automat
 * un link de tracking (utm_source=newsletter), deci clicurile și vânzările ei apar în atribuire. Campania se pregătește
 * aici, iar destinatarii (doar cei cu consimțământ) se descarcă în CSV pentru programul de newsletter al organizatorului.
 */
/** Destinatarii unei campanii (segmentul ei ∩ consimțământ), pentru exportul CSV. */
export function campaignRecipients(owner: number, id: number, now: string): Profile[] {
  const c = getDb().prepare(`SELECT filters FROM campaigns WHERE id = ? AND ${OWN}`).get(id, owner) as { filters: string } | undefined;
  if (!c) return [];
  return applyFilters(profiles(owner), { ...(JSON.parse(c.filters) as Filters), consimtamant: undefined }, now).filter((p) => p.consent === 1);
}

export function sendCampaign(owner: number, c: { eventId?: string | null; subject: string; body: string; filters: Filters; segmentName: string; target?: string | null; schedule?: string | null; now: string }): { id: number; recipients: number; excluded: number } {
  const subject = c.subject.trim().slice(0, 150), body = c.body.trim().slice(0, 20000);
  if (subject.length < 3) throw new Error(t("Scrie subiectul.", "Add a subject."));
  if (body.length < 10) throw new Error(t("Scrie mesajul.", "Write the message."));
  const inSeg = applyFilters(profiles(owner), { ...c.filters, consimtamant: undefined }, c.now);
  const recipients = inSeg.filter((p) => p.consent === 1).length;
  const excluded = inSeg.length - recipients;
  if (!recipients) throw new Error(t("Niciun contact din segment nu a dat consimțământ pentru marketing.", "No one in this segment has given marketing consent."));
  let linkId: number | null = null;
  if (c.target) linkId = createLink(owner, { eventId: c.eventId, label: `Newsletter: ${subject.slice(0, 50)}`, target: c.target, source: "newsletter", medium: "email", campaign: subject }).id;
  const scheduled = c.schedule && c.schedule > c.now ? c.schedule : null;
  const id = Number(getDb().prepare(
    `INSERT INTO campaigns (owner_id, event_id, subject, body, filters, segment_name, status, scheduled_for, sent_at, recipients, excluded, link_id, simulated)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)`,
  ).run(owner, c.eventId ?? null, subject, body, JSON.stringify(c.filters), c.segmentName, scheduled ? "programata" : "pregatita", scheduled, null, recipients, excluded, linkId).lastInsertRowid);
  if (c.eventId) {
    getDb().prepare("INSERT INTO messages (event_id, kind, subject, body, recipients, simulated, created_by) VALUES (?, 'newsletter', ?, ?, ?, 1, ?)")
      .run(c.eventId, subject, body, JSON.stringify([{ segment: c.segmentName, destinatari: recipients }]), String(owner));
  }
  return { id, recipients, excluded };
}

// ── Pixeli (configurați o dată, dați tuturor platformelor) ──

export type Pixels = { ga4?: string; meta?: string; tiktok?: string; gads?: string };
const PIX: Record<keyof Pixels, RegExp> = { ga4: /^G-[A-Z0-9]{4,12}$/, meta: /^\d{8,20}$/, tiktok: /^[A-Z0-9]{10,30}$/, gads: /^AW-\d{6,14}(\/[\w-]+)?$/ };
export const PIXEL_LABEL: Record<keyof Pixels, string> = { ga4: "Google Analytics 4 (Measurement ID)", meta: "Meta Pixel (Facebook / Instagram)", tiktok: "TikTok Pixel", gads: "Google Ads (conversie)" };
export const pixelLabel = (k: keyof Pixels) => (k === "gads" ? t("Google Ads (conversie)", "Google Ads (conversion)") : PIXEL_LABEL[k]);

export function pixelsOf(owner: number): Pixels { return json<Pixels>(kvGet(`marketing.pixels.${owner}`), {}); }
export function savePixels(owner: number, p: Pixels) {
  const out: Pixels = {};
  for (const k of Object.keys(PIX) as (keyof Pixels)[]) {
    const v = (p[k] ?? "").trim().toUpperCase().replace(/^AW-/, "AW-");
    if (!v) continue;
    const val = k === "meta" ? v.replace(/\D/g, "") : v;
    if (!PIX[k].test(val)) throw new Error(`${pixelLabel(k)}: ${t("formatul nu e recunoscut", "format not recognised")} (${k === "ga4" ? "G-XXXXXXX" : k === "gads" ? "AW-123456789" : k === "meta" ? t("doar cifre", "digits only") : t("litere și cifre", "letters and digits")})`);
    out[k] = val;
  }
  kvSet(`marketing.pixels.${owner}`, JSON.stringify(out));
}

/** Fragmentul pentru site-ul propriu al organizatorului: doar pixelii configurați. */
export function snippet(p: Pixels): string {
  const parts: string[] = [];
  if (p.ga4 || p.gads) {
    const id = p.ga4 ?? p.gads!.split("/")[0];
    parts.push(`<script async src="https://www.googletagmanager.com/gtag/js?id=${id}"></script>\n<script>\n  window.dataLayer = window.dataLayer || [];\n  function gtag(){dataLayer.push(arguments);}\n  gtag('js', new Date());\n${p.ga4 ? `  gtag('config', '${p.ga4}');\n` : ""}${p.gads ? `  gtag('config', '${p.gads.split("/")[0]}');\n` : ""}</script>`);
  }
  if (p.meta) parts.push(`<script>\n  !function(f,b,e,v,n,t,s){if(f.fbq)return;n=f.fbq=function(){n.callMethod?n.callMethod.apply(n,arguments):n.queue.push(arguments)};if(!f._fbq)f._fbq=n;n.push=n;n.loaded=!0;n.version='2.0';n.queue=[];t=b.createElement(e);t.async=!0;t.src=v;s=b.getElementsByTagName(e)[0];s.parentNode.insertBefore(t,s)}(window,document,'script','https://connect.facebook.net/en_US/fbevents.js');\n  fbq('init', '${p.meta}');\n  fbq('track', 'PageView');\n</script>`);
  if (p.tiktok) parts.push(`<script>\n  !function (w, d, t) { w.TiktokAnalyticsObject=t; var ttq=w[t]=w[t]||[]; ttq.methods=["page","track","identify"]; ttq.setAndDefer=function(t,e){t[e]=function(){t.push([e].concat(Array.prototype.slice.call(arguments,0)))}}; for(var i=0;i<ttq.methods.length;i++)ttq.setAndDefer(ttq,ttq.methods[i]); ttq.load=function(e){var r=d.createElement("script");r.async=!0;r.src="https://analytics.tiktok.com/i18n/pixel/events.js?sdkid="+e;var s=d.getElementsByTagName("script")[0];s.parentNode.insertBefore(r,s)}; ttq.load('${p.tiktok}'); ttq.page(); }(window, document, 'ttq');\n</script>`);
  return parts.join("\n\n");
}

// ── Rezumatul publicului ──

export type Audience = {
  contacts: number; consent: number; multiPlatform: number; returning: number; orders: number; revenue: number; avgSpend: number;
  byPlatform: { id: string; n: number }[]; cities: { city: string; n: number }[]; perDay: { day: string; n: number }[];
};

/** Publicul unui eveniment (sau al tuturor): câți, câți cu consimțământ, câți pe mai multe platforme, câți revin. */
export function audience(owner: number, eventId?: string): Audience {
  const all = profiles(owner);
  const ps = eventId ? all.filter((p) => p.events.includes(eventId)) : all;
  const db = getDb();
  const ev = eventId ? "AND o.event_id = ?" : "";
  const args = eventId ? [owner, eventId] : [owner];
  const orders = db.prepare(`SELECT o.platform_id p, o.contact_id c, o.amount a, o.ordered_on d FROM contact_orders o JOIN contacts k ON k.id = o.contact_id WHERE k.${OWN} ${ev}`).all(...args) as { p: string | null; c: number; a: number; d: string | null }[];
  // Pe mai multe platforme: pentru un eveniment, contactul a cumpărat la el prin ≥ 2 platforme; altfel, în general.
  const platsPer = new Map<number, Set<string>>();
  for (const o of orders) if (o.p) (platsPer.get(o.c) ?? platsPer.set(o.c, new Set()).get(o.c)!).add(o.p);
  const byP = new Map<string, number>();
  for (const [, s] of platsPer) for (const p of s) byP.set(p, (byP.get(p) ?? 0) + 1);
  const cityN = new Map<string, number>();
  for (const p of ps) if (p.city) cityN.set(p.city, (cityN.get(p.city) ?? 0) + 1);
  const dayN = new Map<string, number>();
  for (const o of orders) if (o.d) dayN.set(o.d, (dayN.get(o.d) ?? 0) + 1);
  const revenue = orders.reduce((a, o) => a + o.a, 0);
  return {
    contacts: ps.length, consent: ps.filter((p) => p.consent).length,
    multiPlatform: [...platsPer.values()].filter((s) => s.size > 1).length,
    returning: ps.filter((p) => p.events.length > 1).length,
    orders: orders.length, revenue, avgSpend: ps.length ? revenue / ps.length : 0,
    byPlatform: [...byP.entries()].map(([id, n]) => ({ id, n })).sort((a, b) => b.n - a.n),
    cities: [...cityN.entries()].map(([city, n]) => ({ city, n })).sort((a, b) => b.n - a.n).slice(0, 8),
    perDay: [...dayN.entries()].map(([day, n]) => ({ day, n })).sort((a, b) => a.day.localeCompare(b.day)),
  };
}
