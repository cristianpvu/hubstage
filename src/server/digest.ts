import { getDb } from "./db.ts";
import { listAllEvents, type EventRow } from "./events.ts";
import { metaOf } from "./calc/sales.ts";
import { pace } from "./calc/insights.ts";
import { cash } from "./calc/bani.ts";
import { computeDeclarations } from "./calc/declaratii.ts";
import { deadlineFor } from "./calc/termene.ts";
import { saveMeta } from "./channels.ts";
import { shareToken, type ShareScope } from "./public-link.ts";
import { acquireLock } from "./kv.ts";
import { today } from "./legal/rules.ts";
import { dayMonth, lei, money } from "../components/format.ts";
import { lang, plural, t, withLang, type Lang } from "../i18n.ts";

// Rapoartele programate: partenerii (artist, sală, sponsor, co-promotor) primesc pe email cifrele evenimentului, cât au
// voie să vadă, plus linkul live. Zilnic sau lunea, în limba aleasă de organizator când l-a programat.

export type Freq = "zilnic" | "luni";
export type Subscriber = { email: string; scope: string; freq?: Freq; last?: string; lang?: Lang };

const DAY = 86400000;
const pct = (a: number, b: number) => (b ? Math.round((a / b) * 100) : 0);

/** Textul emailului: aceleași cifre ca raportul public, tăiate după nivelul de acces. */
export function digestText(e: EventRow, scope: ShareScope, now: string, base = ""): { subject: string; body: string } {
  const p = pace(e, now);
  const g = p.prevWeek.t ? Math.round(((p.week.t - p.prevWeek.t) / p.prevWeek.t) * 100) : null;
  const days = Math.max(0, Math.round((Date.parse(e.starts_at.slice(0, 10)) - Date.parse(now)) / DAY));
  const lines = [
    `${e.name} · ${dayMonth(e.starts_at)} · ${days ? t(`mai sunt ${days} zile`, `${days} ${plural(days, ["zi", "zile"], ["day", "days"])} to go`) : t("azi", "today")}`,
    "",
    `${t("Bilete vândute", "Tickets sold")}: ${lei(p.sold)}${p.capacity ? ` ${t("din", "of")} ${lei(p.capacity)} (${pct(p.sold, p.capacity)}%)` : ""}`,
    `${t("Ultimele 7 zile", "Last 7 days")}: ${lei(p.week.t)} ${t("bilete", "tickets")}${g == null ? "" : `, ${g >= 0 ? "+" : "−"}${Math.abs(g)}% ${t("față de săptămâna dinainte", "vs the week before")}`}`,
    p.capacity && p.projected >= p.capacity ? t("Prognoză: sold-out înainte de eveniment", "Forecast: sold out before the event")
      : `${t("Prognoză la eveniment", "Forecast at the event")}: ~${lei(Math.round(p.projected))} ${t("bilete", "tickets")}${p.method === "pickup" && Math.round(p.high) > Math.round(p.low) ? t(` (între ${lei(Math.round(p.low))} și ${lei(Math.round(p.high))})`, ` (between ${lei(Math.round(p.low))} and ${lei(Math.round(p.high))})`) : ""}`,
  ];
  if (scope !== "bilete") lines.push(t(`Încasat: ${money(Math.round(p.gross))}, ${money(Math.round(p.week.g))} în ultimele 7 zile`, `Revenue: ${money(Math.round(p.gross))}, ${money(Math.round(p.week.g))} in the last 7 days`));
  if (scope === "complet") {
    const c = cash(e, now);
    lines.push("", t(`În cont: ${money(Math.round(c.inBank))} · la platforme: ${money(Math.round(c.atPlatform))} · de pus deoparte: ${money(Math.round(c.setAside))}`, `In the bank: ${money(Math.round(c.inBank))} · held by platforms: ${money(Math.round(c.atPlatform))} · to set aside: ${money(Math.round(c.setAside))}`));
    const rep = computeDeclarations(e.id, now);
    const next = rep.lines.map((l) => ({ l, d: deadlineFor(l.id, e, now) })).filter((x) => x.d.ok && x.d.date >= now)
      .sort((a, b) => ((a.d as { date: string }).date).localeCompare((b.d as { date: string }).date))[0];
    if (next) lines.push(`${t("Următorul termen", "Next deadline")}: ${next.l.label}, ${dayMonth((next.d as { date: string }).date)}`);
  }
  const link = `${base}/raport/${e.id}/${scope}/${shareToken(e.id, scope, metaOf(e).share_v ?? 1)}`;
  lines.push("", t("Raportul live, actualizat la fiecare raport de vânzări:", "The live report, updated with every sales report:"), link, "", t("Trimis prin HubStage în numele organizatorului.", "Sent by HubStage on behalf of the organizer."));
  return { subject: `${e.name}: ${lei(p.sold)} ${t("bilete", "tickets")}${g == null ? "" : ` (${g >= 0 ? "+" : "−"}${Math.abs(g)}% ${t("săptămâna asta", "this week")})`}`, body: lines.join("\n") };
}

/** Salvează emailul și notează când a plecat. E scris în limba abonamentului (cea a organizatorului la programare). */
export function sendDigest(e: EventRow, s: Subscriber, now: string, by = "programat"): number {
  const { subject, body } = withLang(s.lang ?? lang(), () => digestText(e, s.scope as ShareScope, now, process.env.HUBSTAGE_URL ?? ""));
  const id = Number(getDb().prepare("INSERT INTO messages (event_id, kind, subject, body, recipients, simulated, created_by) VALUES (?, 'raport_programat', ?, ?, ?, 1, ?)")
    .run(e.id, subject, body, JSON.stringify([{ nume: s.email, email: s.email }]), by).lastInsertRowid);
  saveMeta(e.id, (m) => { m.share_emails = (m.share_emails ?? []).map((x) => (x.email === s.email ? { ...x, last: now } : x)); });
  return id;
}

export function isDue(s: Subscriber, now: string): boolean {
  if (s.last && s.last >= now) return false;
  return (s.freq ?? "luni") === "zilnic" || new Date(now + "T12:00:00Z").getUTCDay() === 1;
}

/** Trimite tot ce e programat pentru azi, pentru evenimentele care încă nu au trecut (plus o săptămână după). */
export function sendDueDigests(now = today()): number {
  let n = 0;
  for (const e of listAllEvents()) {
    if (Date.parse(now) - Date.parse(e.starts_at.slice(0, 10)) > 7 * DAY) continue;
    for (const s of (metaOf(e).share_emails ?? []) as Subscriber[]) if (isDue(s, now)) { sendDigest(e, s, now); n++; }
  }
  return n;
}

let started = false;
/** Pornit o dată, la pornirea serverului: verifică din oră în oră ce e de trimis (cu lacăt, ca să nu plece de două ori). */
export function startDigests() {
  if (started) return;
  started = true;
  const tick = () => {
    const release = acquireLock("digests", `pid-${process.pid}`, 10 * 60 * 1000);
    if (!release) return;
    try { sendDueDigests(); } catch (err) { console.error("[digest]", err); } finally { release(); }
  };
  setTimeout(tick, 30_000);
  setInterval(tick, 60 * 60 * 1000).unref?.();
}
