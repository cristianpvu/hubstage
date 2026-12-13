import { getDb } from "../db.ts";
import type { EventRow } from "../events.ts";
import { resolveRule, today, type Provenance } from "../legal/rules.ts";
import { countryOf, countryName, packFor } from "../legal/jurisdictions.ts";
import { convert, rateLabel } from "../fx.ts";
import { dueFrom } from "../filings/plan.ts";
import { organizationOf } from "../company.ts";
import { t as tr } from "../../i18n.ts";
import { authorityName } from "../../i18n-data.ts";

// Artiștii străini ai unui eveniment și impozitul reținut la sursă din onorariul lor, în țara în care are loc
// spectacolul. Cota și termenul sunt reguli (pachetul țării; pentru România: ro.artisti-straini.*), deci până la
// verificare apar ca gol. Onorariul în valută se trece în moneda țării la cursul BNR din ziua plății (fx.ts).

export type Engagement = {
  id: number; event_id: string; name: string; country: string; kind: "persoana_fizica" | "firma";
  fee: number; currency: string; residence_cert: number; paid_on: string | null;
};

export function engagementsOf(eventId: string): Engagement[] {
  return getDb().prepare("SELECT * FROM artist_engagements WHERE event_id = ? ORDER BY id").all(eventId) as Engagement[];
}

export function addEngagement(eventId: string, a: { name: string; country: string; kind: string; fee: number; currency: string; cert: boolean; paidOn: string | null }) {
  const name = a.name.trim().slice(0, 80);
  const country = a.country.trim().toUpperCase();
  const currency = a.currency.trim().toUpperCase();
  if (name.length < 2) throw new Error(tr("Scrie numele artistului sau al firmei.", "Enter the artist's or company's name."));
  if (!/^[A-Z]{2}$/.test(country)) throw new Error(tr("Scrie țara de rezidență: codul din două litere, ex. DE.", "Enter the country of residence as a two-letter code, e.g. DE."));
  if (!/^[A-Z]{3}$/.test(currency)) throw new Error(tr("Scrie moneda onorariului, ex. EUR.", "Enter the fee currency, e.g. EUR."));
  if (!Number.isFinite(a.fee) || a.fee <= 0) throw new Error(tr("Onorariul trebuie să fie o sumă pozitivă.", "The fee must be a positive amount."));
  if (a.paidOn && !/^\d{4}-\d{2}-\d{2}$/.test(a.paidOn)) throw new Error(tr("Data plății nu e validă.", "The payment date isn't valid."));
  getDb().prepare("INSERT INTO artist_engagements (event_id, name, country, kind, fee, currency, residence_cert, paid_on) VALUES (?, ?, ?, ?, ?, ?, ?, ?)")
    .run(eventId, name, country, a.kind === "firma" ? "firma" : "persoana_fizica", Math.round(a.fee * 100) / 100, currency, a.cert ? 1 : 0, a.paidOn || null);
}

export function removeEngagement(eventId: string, id: number) {
  getDb().prepare("DELETE FROM artist_engagements WHERE id = ? AND event_id = ?").run(id, eventId);
}

export function setCertificate(eventId: string, id: number, has: boolean) {
  getDb().prepare("UPDATE artist_engagements SET residence_cert = ? WHERE id = ? AND event_id = ?").run(has ? 1 : 0, id, eventId);
}

export type Withholding = {
  eng: Engagement; applies: boolean; reason?: string;
  ok: boolean; gap?: string; ruleId: string | null;
  rate?: number; base?: number; tax?: number; currency: string; fxNote?: string; from?: Provenance;
  due: string | null; dueGap?: string; missing: string[];
};

const num = (v: Record<string, unknown>, ...keys: string[]) => { for (const k of keys) if (typeof v[k] === "number") return v[k] as number; return null; };

/** Regula de cotă pentru un angajament: în România depinde de certificat și de forma artistului; altfel cota țării. */
function rateRuleFor(cc: string, e: Engagement): string {
  if (cc === "RO") return !e.residence_cert ? "ro.artisti-straini.fara-certificat" : e.kind === "firma" ? "ro.artisti-straini.firma" : "ro.artisti-straini.pf";
  return `${cc.toLowerCase()}.artisti-straini.cota`;
}

export function withholdingFor(e: EventRow, g: Engagement, on: string = today()): Withholding {
  const cc = countryOf(e);
  const currency = packFor(cc)?.moneda ?? "RON";
  const missing: string[] = [];
  if (g.country === cc) return { eng: g, applies: false, reason: tr(`rezident în ${countryName(cc)}: nu se reține impozit de nerezident`, `resident in ${countryName(cc)}: no non-resident tax is withheld`), ok: true, ruleId: null, currency, due: null, missing };
  if (!g.residence_cert) missing.push(tr("certificatul de rezidență fiscală, la dosar în ziua plății (fără el se aplică regimul fără convenție)", "the tax residence certificate, on file on the payment day (without it the no-treaty rate applies)"));
  if (!g.paid_on) missing.push(tr("data plății (pentru cursul din ziua plății și pentru termen)", "the payment date (for that day's exchange rate and the deadline)"));
  const day = g.paid_on ?? on;

  // Baza, în moneda țării
  const conv = convert(g.fee, g.currency, currency, day);
  const base = conv.ok ? conv.amount : null;
  const fxNote = conv.ok && conv.rates.length ? conv.rates.map(rateLabel).join(" · ") + (cc === "RO" ? "" : tr(" (curs BNR încrucișat; cursul oficial al țării se confirmă la plată)", " (BNR cross rate; the country's official rate is confirmed at payment)")) : undefined;

  // Pragul pe reprezentație (ex. Germania): sub prag nu se reține nimic.
  const prag = resolveRule<Record<string, unknown>>(`${cc.toLowerCase()}.artisti-straini.prag`, on);
  if (prag.ok && conv.ok) {
    const limit = num(prag.value, "valoare", "suma", "prag");
    if (limit != null && base! <= limit) return { eng: g, applies: false, reason: tr(`sub pragul pe reprezentație (${limit} ${currency})`, `below the per-performance threshold (${limit} ${currency})`), ok: true, ruleId: prag.from.ruleId, from: prag.from, currency, base: base!, due: null, missing };
  }

  // Termenul
  const tRule = cc === "RO" ? "ro.artisti-straini.termen" : `${cc.toLowerCase()}.artisti-straini.termen`;
  const t = resolveRule<Record<string, unknown>>(tRule, on);
  const due = t.ok ? dueFrom(t.value as Parameters<typeof dueFrom>[0], day) : null;
  const dueGap = t.ok ? (due ? undefined : tr("termenul are o formă pe care nu o putem încă transforma în dată", "the deadline has a form we can't turn into a date yet")) : t.gap;

  const ruleId = rateRuleFor(cc, g);
  const r = resolveRule<Record<string, unknown>>(ruleId, on);
  if (!r.ok) return { eng: g, applies: true, ok: false, gap: r.gap, ruleId, currency, base: base ?? undefined, fxNote, due, dueGap, missing };
  if (!conv.ok) return { eng: g, applies: true, ok: false, gap: tr(`onorariul în ${g.currency} nu se poate trece în ${currency}: ${conv.gap}`, `the fee in ${g.currency} can't be converted to ${currency}: ${conv.gap}`), ruleId, currency, due, dueGap, missing };
  const rate = num(r.value, "procent");
  if (rate == null) return { eng: g, applies: true, ok: false, gap: tr(`regula are o formă necunoscută (${JSON.stringify(r.value)})`, `the rule has an unknown form (${JSON.stringify(r.value)})`), ruleId, currency, base: base!, due, dueGap, missing };
  const tax = Math.round(base! * rate) / 100;
  return { eng: g, applies: true, ok: true, ruleId, rate, base: base!, tax, currency, fxNote, from: r.from, due, dueGap, missing };
}

export function withholdings(e: EventRow, on?: string): Withholding[] {
  return engagementsOf(e.id).map((g) => withholdingFor(e, g, on));
}

const OBLIGATION = "artisti-straini.impozit";

/**
 * Depunerea impozitului reținut artiștilor nerezidenți, în planul de depuneri al evenimentului (apelat din
 * planFilings). În România pleacă la contabil (D100); în altă țară, la autoritatea de acolo (portalul ei).
 */
export function planWithholding(e: EventRow, actingUserId?: number) {
  const db = getDb();
  const ws = withholdings(e).filter((w) => w.applies);
  const existing = db.prepare("SELECT id, status FROM filings WHERE event_id = ? AND obligation = ? AND period = ''").get(e.id, OBLIGATION) as { id: number; status: string } | undefined;
  if (!ws.length) {
    if (existing && !["trimis", "confirmat"].includes(existing.status)) db.prepare("DELETE FROM filings WHERE id = ?").run(existing.id);
    return;
  }
  if (existing && ["trimis", "confirmat"].includes(existing.status)) return;
  const cc = countryOf(e);
  const ownerId = (e as EventRow & { owner_id?: number | null }).owner_id ?? actingUserId;
  const org = ownerId ? organizationOf(ownerId) : undefined;
  const missing = new Set<string>();
  for (const w of ws) {
    for (const m of w.missing) missing.add(`${w.eng.name}: ${m}`);
    if (!w.ok) missing.add(`${w.eng.name}, impozitul: ${w.gap}`);
    if (w.dueGap) missing.add(`termenul: ${w.dueGap}`);
  }
  let channel = "portal", recipient: string | null = null;
  if (cc === "RO") {
    channel = "contabil";
    recipient = org?.email_contabil ?? null;
    if (!recipient) missing.add(tr("emailul contabilului (o singură dată, în datele firmei)", "your accountant's email (once, in your company details)"));
  }
  const authority = cc === "RO" ? tr("ANAF (D100, prin contabil)", "ANAF (D100, via your accountant)") : authorityName(packFor(cc)?.obligatii.find((o) => o.tip === "artisti_straini" && o.autoritate)?.autoritate) ?? tr(`autoritatea fiscală din ${countryName(cc)}`, `the tax authority in ${countryName(cc)}`);
  const total = ws.reduce((a, w) => a + (w.ok ? w.tax ?? 0 : 0), 0);
  const cur = ws[0].currency;
  const due = ws.map((w) => w.due).filter((d): d is string => !!d).sort()[0] ?? null;
  const body = [
    tr("Bună ziua,", "Hello,"),
    "",
    tr(`Impozitul reținut la sursă din onorariile artiștilor nerezidenți pentru „${e.name}” (${countryName(cc)}), de declarat la ${authority}:`, `Tax withheld from non-resident artists' fees for “${e.name}” (${countryName(cc)}), to be filed with ${authority}:`),
    ...ws.map((w) => tr(`- ${w.eng.name} (${w.eng.country}, ${w.eng.kind === "firma" ? "firmă" : "persoană fizică"}): onorariu ${w.eng.fee} ${w.eng.currency}`, `- ${w.eng.name} (${w.eng.country}, ${w.eng.kind === "firma" ? "company" : "individual"}): fee ${w.eng.fee} ${w.eng.currency}`) +
      (w.ok ? tr(`, bază ${w.base} ${w.currency}, cota ${w.rate}%, impozit ${w.tax} ${w.currency}`, `, base ${w.base} ${w.currency}, rate ${w.rate}%, tax ${w.tax} ${w.currency}`) : tr(", impozitul: în pregătire", ", tax: being prepared")) + (w.fxNote ? ` (${w.fxNote})` : "")),
    total ? tr(`Total de plată: ${Math.round(total * 100) / 100} ${cur}.`, `Total to pay: ${Math.round(total * 100) / 100} ${cur}.`) : "",
  ].filter((l, i, a) => l !== "" || a[i - 1] !== "").join("\n");
  db.prepare(
    `INSERT INTO filings (event_id, obligation, period, status, channel, recipient, institution_id, subject, body, documents, missing, due_on, updated_at)
     VALUES (?, ?, '', ?, ?, ?, NULL, ?, ?, '[]', ?, ?, datetime('now'))
     ON CONFLICT(event_id, obligation, period) DO UPDATE SET status = CASE WHEN filings.status = 'aprobat' AND excluded.status = 'pregatit' THEN filings.status ELSE excluded.status END,
       channel = excluded.channel, recipient = excluded.recipient, subject = excluded.subject, body = excluded.body,
       missing = excluded.missing, due_on = excluded.due_on, updated_at = datetime('now')`,
  ).run(e.id, OBLIGATION, missing.size ? "lipsa_date" : "pregatit", channel, recipient,
    tr(`Impozit reținut artiștilor nerezidenți: ${e.name} (${authority})`, `Tax withheld from non-resident artists: ${e.name} (${authority})`), body, JSON.stringify([...missing]), due);
}
