import { getDb } from "./db.ts";
import { BASE } from "../money.ts";
import { locale, t } from "../i18n.ts";
import { dateRo } from "../components/format.ts";

// Cursurile de schimb: doar cursurile de referință publicate de BNR (curs.bnr.ro), păstrate în fx_rates cu ziua lor.
// O conversie spune mereu ce curs a folosit (monedă, zi, valoare), ca să poată fi verificată.
//
// Ce dată se folosește e o alegere a apelantului: pentru afișare (Tablou, Evenimente) ziua vânzării; pentru taxe,
// ziua o dă o regulă legală (src/server/calc/declaratii.ts), nu codul de aici.

const FEED = "https://curs.bnr.ro";
const LATEST = `${FEED}/nbrfxrates10days.xml`;
const YEAR = (y: number) => `${FEED}/files/xml/years/nbrfxrates${y}.xml`;
/** BNR nu publică în weekend și în zilele libere: se folosește ultimul curs publicat, dar nu mai vechi de atât. */
const MAX_AGE_DAYS = 7;

export type Rate = { currency: string; day: string; ron: number };
export type RateResult = ({ ok: true } & Rate) | { ok: false; gap: string };

/** Citește un fișier XML BNR (zilnic, pe 10 zile sau anual) în rânduri { zi, monedă, lei pe unitate }. */
export function parseBnrXml(xml: string): Rate[] {
  const out: Rate[] = [];
  for (const cube of xml.matchAll(/<Cube\s+date="(\d{4}-\d{2}-\d{2})"\s*>([\s\S]*?)<\/Cube>/g)) {
    for (const r of cube[2].matchAll(/<Rate\s+currency="([A-Z]{3})"(?:\s+multiplier="(\d+)")?\s*>([\d.]+)<\/Rate>/g)) {
      const value = Number(r[3]);
      const mult = r[2] ? Number(r[2]) : 1;
      if (Number.isFinite(value) && value > 0 && mult > 0) out.push({ day: cube[1], currency: r[1], ron: value / mult });
    }
  }
  return out;
}

export function storeRates(rows: Rate[]): number {
  const db = getDb();
  const ins = db.prepare("INSERT INTO fx_rates (day, currency, ron) VALUES (?, ?, ?) ON CONFLICT(day, currency) DO UPDATE SET ron = excluded.ron");
  db.exec("BEGIN");
  try {
    for (const r of rows) ins.run(r.day, r.currency, r.ron);
    db.exec("COMMIT");
  } catch (e) {
    db.exec("ROLLBACK");
    throw e;
  }
  cache.clear();
  return rows.length;
}

/**
 * Aduce cursurile: ultimele 10 zile și, pentru anii ceruți, arhiva anuală (vânzări sau viramente mai vechi).
 * Fără rețea nu aruncă: întoarce eroarea, iar conversiile rămân goluri până la următoarea sincronizare.
 */
export async function syncFx(years: number[] = []): Promise<{ stored: number; errors: string[] }> {
  const errors: string[] = [];
  let stored = 0;
  for (const url of [LATEST, ...[...new Set(years)].map(YEAR)]) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(30_000), redirect: "manual" });
      if (!res.ok) { errors.push(`${url}: HTTP ${res.status}`); continue; }
      const rows = parseBnrXml(await res.text());
      if (!rows.length) { errors.push(`${url}: niciun curs în fișier`); continue; }
      stored += storeRates(rows);
    } catch (e) {
      errors.push(`${url}: ${(e as Error).message}`);
    }
  }
  return { stored, errors };
}

/** Anii pentru care există vânzări sau viramente în altă monedă decât leul (ca sincronizarea să aducă arhiva lor). */
export function yearsNeeded(): number[] {
  const rows = getDb()
    .prepare(
      `SELECT DISTINCT substr(sold_on, 1, 4) y FROM sales_lines WHERE currency <> 'RON' AND sold_on IS NOT NULL
       UNION SELECT DISTINCT substr(COALESCE(received_on, due_on), 1, 4) FROM payouts WHERE currency <> 'RON' AND COALESCE(received_on, due_on) IS NOT NULL`,
    )
    .all() as { y: string }[];
  return rows.map((r) => Number(r.y)).filter((y) => y > 2000);
}

const cache = new Map<string, RateResult>();

/** Cursul BNR al monedei valabil în ziua dată: cel publicat în ziua aceea sau, dacă nu există, ultimul dinainte. */
export function rateOn(currency: string, day: string): RateResult {
  if (currency === BASE) return { ok: true, currency, day: day.slice(0, 10), ron: 1 };
  const d = day.slice(0, 10);
  const key = `${currency}|${d}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const row = getDb()
    .prepare("SELECT day, ron FROM fx_rates WHERE currency = ? AND day <= ? ORDER BY day DESC LIMIT 1")
    .get(currency, d) as { day: string; ron: number } | undefined;
  const age = row ? (Date.parse(d) - Date.parse(row.day)) / 86400000 : Infinity;
  const res: RateResult = row && age <= MAX_AGE_DAYS
    ? { ok: true, currency, day: row.day, ron: row.ron }
    : { ok: false, gap: t(`cursul BNR pentru ${currency} din ${dateRo(d)} nu e încă adus`, `the BNR rate for ${currency} on ${dateRo(d)} hasn't been fetched yet`) };
  if (cache.size > 5000) cache.clear();
  cache.set(key, res);
  return res;
}

export type Converted = { ok: true; amount: number; rates: Rate[] } | { ok: false; gap: string };

/** Convertește o sumă din `from` în `to`, prin leu, la cursurile BNR din ziua dată. Rotunjit la bani. */
export function convert(amount: number, from: string, to: string, day: string): Converted {
  if (from === to) return { ok: true, amount, rates: [] };
  const a = rateOn(from, day);
  if (!a.ok) return a;
  const b = rateOn(to, day);
  if (!b.ok) return b;
  const rates = [a, b].filter((r) => r.currency !== BASE).map(({ currency, day: d, ron }) => ({ currency, day: d, ron }));
  return { ok: true, amount: Math.round(((amount * a.ron) / b.ron) * 100) / 100, rates };
}

/** „1 EUR = 5,0968 lei (BNR, 11.12.2026)”: cursul folosit, scris pentru om. */
export const rateLabel = (r: Rate) =>
  `1 ${r.currency} = ${r.ron.toLocaleString(locale(), { maximumFractionDigits: 4 })} ${t("lei", "RON")} (BNR, ${dateRo(r.day)})`;
