import { getDb } from "../db.ts";
import { convert } from "../fx.ts";
import { BASE } from "../../money.ts";
import { listEvents, type EventRow } from "../events.ts";
import { allPlatforms, categorySales, metaOf } from "./sales.ts";
import { saveMeta } from "../channels.ts";
import { t as tr } from "../../i18n.ts";
import { dayMonth, lei as fmt } from "../../components/format.ts";
import { computeDeclarations } from "./declaratii.ts";

// Analiza vânzărilor pentru Tablou: ritmul cumulat față de țintă, prognoza până în ziua evenimentului, comparația cu
// o ediție anterioară (aliniată pe „zile până la eveniment”), ziua săptămânii, categoriile care se termină și
// observații scrise din cifre. Totul din rapoartele confirmate; nimic legal aici, deci fără reguli.

const DAY = 86400000;
const iso = (t: number) => new Date(t).toISOString().slice(0, 10);
const at = (d: string) => Date.parse(d.slice(0, 10));
const CONFIRMED = "JOIN sales_reports r ON r.id = l.report_id AND r.status = 'confirmat'";

export type Moment = { data: string; eticheta: string };
export type Target = { bilete?: number; lei?: number };

/**
 * Bilete și încasări pe zile, în moneda evenimentului: vânzările în altă monedă se convertesc la cursul BNR din ziua
 * lor. O zi fără curs își păstrează biletele, iar suma ei rămâne în afara ritmului (nu se presupune un curs).
 */
function perDay(eventId: string, platform?: string) {
  const db = getDb();
  const meta = JSON.parse((db.prepare("SELECT meta FROM events WHERE id = ?").get(eventId) as { meta: string } | undefined)?.meta ?? "{}") as { currency?: string };
  const to = meta.currency ?? BASE;
  const rows = db
    .prepare(
      `SELECT l.sold_on day, l.currency cur, SUM(l.tickets) t, SUM(l.gross) g FROM sales_lines l ${CONFIRMED}
       WHERE l.event_id = ? AND l.sold_on IS NOT NULL ${platform ? "AND l.platform_id = ?" : ""} GROUP BY day, cur ORDER BY day`,
    )
    .all(...(platform ? [eventId, platform] : [eventId])) as { day: string; cur: string; t: number; g: number }[];
  const out: { day: string; t: number; g: number }[] = [];
  for (const r of rows) {
    const c = r.cur === to ? null : convert(r.g, r.cur, to, r.day);
    const g = c == null ? r.g : c.ok ? c.amount : 0;
    const last = out.at(-1);
    if (last?.day === r.day) { last.t += r.t; last.g += g; } else out.push({ day: r.day, t: r.t, g });
  }
  return out;
}

/** Bilete vândute în fereastra [to − days + 1, to]. */
function windowSum(rows: { day: string; t: number; g: number }[], to: string, days: number) {
  const a = at(to) - (days - 1) * DAY, b = at(to);
  return rows.filter((r) => at(r.day) >= a && at(r.day) <= b).reduce((s, r) => ({ t: s.t + r.t, g: s.g + r.g }), { t: 0, g: 0 });
}

export type Pace = {
  points: { day: string; t: number; g: number }[];
  forecast: { day: string; t: number }[];
  sold: number; gross: number; capacity: number; target: number; targetLei: number | null;
  rate7: number; rateNeeded: number | null; projected: number; daysLeft: number; avgPrice: number;
  week: { t: number; g: number }; prevWeek: { t: number; g: number };
  /** Cum s-a făcut prognoza: după forma vânzărilor edițiilor trecute (pickup) sau liniar, la ritmul ultimei săptămâni. */
  method: "pickup" | "liniar"; low: number; high: number; basis: string[]; soldOutChance: number | null;
};

/** Cumulat zi de zi de la prima vânzare până azi (sau până la eveniment), plus prognoza liniară la ritmul ultimei săptămâni. */
export function pace(e: EventRow, now: string): Pace {
  const rows = perDay(e.id);
  const m = metaOf(e);
  const capacity = e.capacity ?? 0;
  const target = m.tinta?.bilete ?? capacity;
  const eventDay = e.starts_at.slice(0, 10);
  const end = at(now) < at(eventDay) ? now : eventDay;
  const points: Pace["points"] = [];
  if (rows.length) {
    let t = 0, g = 0;
    const last = Math.max(at(end), at(rows[rows.length - 1].day));
    for (let d = at(rows[0].day); d <= last; d += DAY) {
      const r = rows.find((x) => at(x.day) === d);
      t += r?.t ?? 0; g += r?.g ?? 0;
      points.push({ day: iso(d), t, g });
    }
  }
  const sold = points.at(-1)?.t ?? 0;
  const gross = points.at(-1)?.g ?? 0;
  const lastDay = points.at(-1)?.day ?? now;
  const week = windowSum(rows, lastDay, 7);
  const prevWeek = windowSum(rows, iso(at(lastDay) - 7 * DAY), 7);
  const rate7 = week.t / 7;
  const daysLeft = Math.max(0, Math.round((at(eventDay) - at(lastDay)) / DAY));
  const cap = capacity || Infinity;
  const forecast: Pace["forecast"] = [];
  const linearEnd = Math.min(cap, sold + rate7 * daysLeft);
  // Pickup (Weatherford & Kimes 2003, adaptat): forma curbei evenimentelor încheiate, pe fracțiunea scursă din perioada
  // de vânzare. Dacă la fracțiunea u un eveniment avea vândut s(u) din total, prognoza e vândut / s(u). Mediana dă
  // valoarea centrală, extremele intervalul. Fără evenimente trecute comparabile, rămâne prognoza liniară.
  const firstDay = points[0]?.day ?? lastDay;
  const span = Math.max(1, (at(eventDay) - at(firstDay)) / DAY);
  const u = Math.min(1, (at(lastDay) - at(firstDay)) / DAY / span);
  const shapes = daysLeft > 0 && sold > 0 ? pastShapes(e, now) : [];
  const fromShape = shapes.map((sh) => ({ name: sh.name, s: shareAt(sh.pts, u), pts: sh.pts })).filter((x) => x.s >= 0.03);
  let method: Pace["method"] = "liniar";
  let projected = linearEnd, low = linearEnd, high = linearEnd;
  let curve: (v: number) => number = (v) => Math.min(cap, sold + rate7 * (v - u) * span);
  if (fromShape.length) {
    const ends = fromShape.map((x) => Math.min(cap, sold / x.s)).sort((a, b) => a - b);
    projected = ends[Math.floor(ends.length / 2)];
    low = Math.min(ends[0], linearEnd); high = Math.max(ends[ends.length - 1], linearEnd);
    method = "pickup";
    const mid = fromShape[Math.floor(fromShape.length / 2)];
    curve = (v) => Math.min(cap, sold * (shareAt(mid.pts, v) / mid.s));
  }
  for (let i = 1; i <= daysLeft; i++) forecast.push({ day: iso(at(lastDay) + i * DAY), t: Math.max(sold, curve(u + i / span)) });
  if (forecast.length) forecast[forecast.length - 1].t = projected;
  const all = method === "pickup" ? [...fromShape.map((x) => Math.min(cap, sold / x.s)), linearEnd] : [linearEnd];
  const soldOutChance = capacity && daysLeft > 0 ? all.filter((v) => v >= capacity * 0.98).length / all.length : null;
  return {
    points, forecast, sold, gross, capacity, target, targetLei: m.tinta?.lei ?? null,
    rate7, rateNeeded: daysLeft > 0 && target > sold ? (target - sold) / daysLeft : null,
    projected, daysLeft, avgPrice: sold ? gross / sold : 0, week, prevWeek,
    method, low, high, basis: fromShape.map((x) => x.name), soldOutChance,
  };
}

/** Forma vânzărilor evenimentelor încheiate: (fracțiune din perioada de vânzare, fracțiune din totalul vândut). */
function pastShapes(e: EventRow, now: string): { name: string; pts: [number, number][] }[] {
  // Doar evenimente încheiate (vânzarea lor e completă), altfel forma ar fi trunchiată.
  return listEvents(e.owner_id ?? null).filter((x) => x.id !== e.id && x.starts_at.slice(0, 10) < now.slice(0, 10)).map((x) => {
    const rows = perDay(x.id);
    if (rows.length < 5) return null;
    const total = rows.reduce((a, r) => a + r.t, 0);
    const a0 = at(rows[0].day), span = Math.max(1, at(x.starts_at) - a0);
    let c = 0;
    const pts: [number, number][] = [[0, 0]];
    for (const r of rows) { c += r.t; pts.push([Math.min(1, (at(r.day) - a0) / span), c / total]); }
    if (pts[pts.length - 1][0] < 1) pts.push([1, 1]);
    return { name: x.name, pts };
  }).filter((x): x is { name: string; pts: [number, number][] } => !!x);
}
function shareAt(pts: [number, number][], u: number): number {
  if (u <= 0) return 0;
  for (let i = 1; i < pts.length; i++) {
    if (pts[i][0] >= u) { const [x0, y0] = pts[i - 1], [x1, y1] = pts[i]; return x1 === x0 ? y1 : y0 + ((u - x0) / (x1 - x0)) * (y1 - y0); }
  }
  return 1;
}

/** Curba unui eveniment ca % din capacitate, pe „zile până la eveniment” (−60 … 0), ca două ediții să se poată suprapune. */
export function curveByT(e: EventRow): { t: number; pct: number; sold: number }[] {
  const rows = perDay(e.id);
  if (!rows.length) return [];
  const cap = e.capacity || rows.reduce((a, r) => a + r.t, 0) || 1;
  const ev = at(e.starts_at);
  let c = 0;
  const out: { t: number; pct: number; sold: number }[] = [];
  for (let d = at(rows[0].day); d <= Math.min(at(rows[rows.length - 1].day), ev); d += DAY) {
    c += rows.find((r) => at(r.day) === d)?.t ?? 0;
    out.push({ t: Math.round((d - ev) / DAY), pct: (c / cap) * 100, sold: c });
  }
  return out;
}

/** Evenimente cu care se poate compara: întâi cele cu un cuvânt comun în nume (altă ediție), apoi același tip. */
export function comparables(e: EventRow): { e: EventRow; score: number }[] {
  const words = (s: string) => new Set(s.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "").split(/[^a-z0-9]+/).filter((w) => w.length > 3));
  const mine = words(e.name);
  const withSales = new Set((getDb().prepare(`SELECT DISTINCT l.event_id id FROM sales_lines l ${CONFIRMED}`).all() as { id: string }[]).map((r) => r.id));
  return listEvents(e.owner_id ?? null)
    .filter((x) => x.id !== e.id && withSales.has(x.id))
    .map((x) => ({ e: x, score: [...words(x.name)].filter((w) => mine.has(w)).length * 10 + (x.kind === e.kind ? 3 : 0) + (x.starts_at < e.starts_at ? 2 : 0) }))
    .sort((a, b) => b.score - a.score || b.e.starts_at.localeCompare(a.e.starts_at));
}

const WD = () => tr("luni marți miercuri joi vineri sâmbătă duminică", "Monday Tuesday Wednesday Thursday Friday Saturday Sunday").split(" ");
/** Bilete pe ziua săptămânii (luni = 0). `day` = numele zilei, în limba interfeței. */
export function weekdayMix(eventId: string): { day: string; t: number }[] {
  const out = WD().map((day) => ({ day, t: 0 }));
  for (const r of perDay(eventId)) out[(new Date(r.day).getUTCDay() + 6) % 7].t += r.t;
  return out;
}

export type CatForecast = { name: string; price: number; capacity: number; sold: number; rate: number; soldOutOn: string | null; pct: number };
/** Pentru fiecare categorie: cât s-a vândut, ritmul din ultimele 14 zile și ziua în care s-ar termina la ritmul ăsta. */
export function categoryForecast(e: EventRow, now: string): CatForecast[] {
  const rows = getDb()
    .prepare(`SELECT l.category c, SUM(l.tickets) t FROM sales_lines l ${CONFIRMED} WHERE l.event_id = ? AND l.sold_on > ? GROUP BY l.category`)
    .all(e.id, iso(at(now) - 14 * DAY)) as { c: string | null; t: number }[];
  return categorySales(e).map((c) => {
    const rate = (rows.find((r) => r.c === c.name)?.t ?? 0) / 14;
    const left = c.capacity - c.sold;
    const days = rate > 0 && left > 0 ? Math.ceil(left / rate) : null;
    const soldOutOn = left <= 0 ? now : days != null && at(now) + days * DAY <= at(e.starts_at) ? iso(at(now) + days * DAY) : null;
    return { ...c, rate, soldOutOn, pct: c.capacity ? (c.sold / c.capacity) * 100 : 0 };
  });
}

export type PlatformTrend = { pid: string; name: string; color: string | null; week: number; prev: number; share: number; growth: number | null };
/** Fiecare platformă: biletele din ultima săptămână față de cea dinainte și ponderea în săptămâna curentă. */
export function platformTrends(e: EventRow, lastDay: string): PlatformTrend[] {
  const plats = allPlatforms();
  const ids = (getDb().prepare(`SELECT DISTINCT l.platform_id id FROM sales_lines l ${CONFIRMED} WHERE l.event_id = ?`).all(e.id) as { id: string }[]).map((r) => r.id);
  const rows = ids.map((pid) => {
    const d = perDay(e.id, pid);
    const p = plats.find((x) => x.id === pid);
    return { pid, name: p?.name ?? pid, color: p?.color ?? null, week: windowSum(d, lastDay, 7).t, prev: windowSum(d, iso(at(lastDay) - 7 * DAY), 7).t };
  });
  const tot = rows.reduce((a, r) => a + r.week, 0) || 1;
  return rows.map((r) => ({ ...r, share: (r.week / tot) * 100, growth: r.prev ? ((r.week - r.prev) / r.prev) * 100 : null })).sort((a, b) => b.week - a.week);
}

export type Observation = { tone: "ok" | "warn" | "bad" | "info"; text: string; /** Pentru „De făcut azi”: ce fel de semnal e. */ kind?: "sub_tinta" | "prea_ieftin"; days?: number; gain?: number };
const dm = dayMonth;

/** Ce ar observa un om care se uită la cifre: ritm, țintă, categorii, platforme, ziua bună, efectul unui moment de marketing. */
export function observations(e: EventRow, now: string, cmp?: EventRow | null): Observation[] {
  const p = pace(e, now);
  const out: Observation[] = [];
  if (!p.sold) return [{ tone: "info", text: tr("Încă nu sunt vânzări confirmate. Observațiile apar după primul raport.", "No confirmed sales yet. Observations appear after the first report.") }];

  // Cât rămâne din fiecare leu de bilet după comisioane și taxe (din Declarații): ca impactul să fie spus în bani reali.
  const rep = computeDeclarations(e.id, now);
  const net = rep.totals.gross ? Math.max(0, (rep.totals.gross - rep.totals.commission - rep.dueTotal) / rep.totals.gross) : 0;
  const full = p.capacity > 0 && p.projected >= p.capacity * 0.98;
  if (p.prevWeek.t) {
    const g = ((p.week.t - p.prevWeek.t) / p.prevWeek.t) * 100;
    // O săptămână mai slabă contează doar dacă schimbă finalul: dacă prognoza e tot sală plină, e zgomot.
    if (g >= 0) out.push({ tone: "ok", text: tr(`Ultimele 7 zile: ${fmt(p.week.t)} bilete, +${fmt(g)}% față de săptămâna dinainte.`, `Last 7 days: ${fmt(p.week.t)} tickets, +${fmt(g)}% vs the week before.`) });
    else if (full || (p.target && p.projected >= p.target)) out.push({ tone: "info", text: tr(`Ultimele 7 zile: ${fmt(p.week.t)} bilete, −${fmt(Math.abs(g))}% față de săptămâna dinainte. Nu schimbă nimic: prognoza rămâne ${full ? "sală plină" : `peste țintă (~${fmt(p.projected)})`}.`, `Last 7 days: ${fmt(p.week.t)} tickets, −${fmt(Math.abs(g))}% vs the week before. It changes nothing: the forecast is still ${full ? "a full house" : `above target (~${fmt(p.projected)})`}.`) });
    else out.push({ tone: "warn", text: tr(`Ultimele 7 zile: ${fmt(p.week.t)} bilete, −${fmt(Math.abs(g))}% față de săptămâna dinainte. Dacă ritmul rămâne așa, ajungi la ~${fmt(p.projected)} bilete${p.capacity ? `, adică ${fmt(p.capacity - p.projected)} locuri goale (~${fmt((p.capacity - p.projected) * p.avgPrice * net)} lei net pierduți)` : ""}.`, `Last 7 days: ${fmt(p.week.t)} tickets, −${fmt(Math.abs(g))}% vs the week before. If the pace stays like this, you reach ~${fmt(p.projected)} tickets${p.capacity ? `, that's ${fmt(p.capacity - p.projected)} empty seats (~${fmt((p.capacity - p.projected) * p.avgPrice * net)} RON net lost)` : ""}.`) });
  }
  if (p.daysLeft > 0 && p.target) {
    if (p.rateNeeded == null) out.push({ tone: "ok", text: tr(`Ținta de ${fmt(p.target)} bilete e atinsă.`, `The ${fmt(p.target)}-ticket target is reached.`) });
    else if (p.rate7 >= p.rateNeeded) out.push({ tone: "ok", text: tr(`Pe drumul bun: vinzi ${fmt(p.rate7)} pe zi, ai nevoie de ${fmt(Math.ceil(p.rateNeeded))} ca să ajungi la ${fmt(p.target)}.`, `On track: you sell ${fmt(p.rate7)} a day and need ${fmt(Math.ceil(p.rateNeeded))} to reach ${fmt(p.target)}.`) });
    else {
      const x = p.rateNeeded / Math.max(p.rate7, 0.1);
      const empty = Math.max(0, (p.capacity || p.target) - p.projected);
      const lost = empty && p.capacity ? tr(` · ~${fmt(empty)} locuri goale, ~${fmt(empty * p.avgPrice * net)} lei net nefăcuți`, ` · ~${fmt(empty)} empty seats, ~${fmt(empty * p.avgPrice * net)} RON net not earned`) : "";
      // Fără o țintă pusă de organizator, ținta e sala plină: spunem unde ajunge, nu „×25”.
      if (!metaOf(e).tinta) out.push({ tone: p.projected < p.capacity * 0.6 ? "warn" : "info", text: tr(`La ritmul de acum ajungi la ~${fmt(p.projected)} din ${fmt(p.capacity)} locuri (${fmt((p.projected / p.capacity) * 100)}%)${lost}.`, `At the current pace you reach ~${fmt(p.projected)} of ${fmt(p.capacity)} seats (${fmt((p.projected / p.capacity) * 100)}%)${lost}.`) });
      else if (x > 3) out.push({ tone: "bad", kind: "sub_tinta", text: tr(`Ținta de ${fmt(p.target)} nu mai e realistă: ar cere de ${x.toFixed(0)} ori ritmul de acum. La ritmul ăsta ajungi la ~${fmt(p.projected)}${lost}. Coboară ținta sau pune bani în promovare acum.`, `The ${fmt(p.target)} target is no longer realistic: it would take ${x.toFixed(0)}× the current pace. At this pace you reach ~${fmt(p.projected)}${lost}. Lower the target or put money into promotion now.`) });
      else out.push({ tone: "warn", kind: "sub_tinta", text: tr(`Sub țintă: la ${fmt(p.rate7)} bilete pe zi ajungi la ~${fmt(p.projected)}. Pentru ${fmt(p.target)} ai nevoie de ${fmt(Math.ceil(p.rateNeeded))} pe zi (×${x.toFixed(1)})${lost}.`, `Behind target: at ${fmt(p.rate7)} tickets a day you reach ~${fmt(p.projected)}. For ${fmt(p.target)} you need ${fmt(Math.ceil(p.rateNeeded))} a day (×${x.toFixed(1)})${lost}.`) });
    }
  }
  // Preț prea mic (Leslie & Sorensen 2014: vânzările rapide și sold-out-urile timpurii semnalează un preț sub cerere).
  if (p.soldOutChance != null && p.soldOutChance >= 0.75 && p.daysLeft > 30 && p.capacity) {
    const dayOut = p.forecast.find((f) => f.t >= p.capacity * 0.98)?.day;
    const early = dayOut ? Math.round((at(e.starts_at) - at(dayOut)) / DAY) : 0;
    const left = Math.max(0, p.capacity - p.sold);
    const extra = left * p.avgPrice * 0.1 * net;
    if (dayOut && early > 14) out.push({ tone: "warn", kind: "prea_ieftin", days: early, gain: Math.round(extra), text: tr(
      `Vinzi prea ieftin: după ${p.method === "pickup" ? `forma vânzărilor la ${p.basis.join(", ")}` : "ritmul actual"}, biletele se termină în jur de ${dm(dayOut)}, cu ${early} de zile înainte de eveniment. Un preț cu 10% mai mare pe cele ${fmt(left)} bilete rămase ar aduce ~${fmt(extra)} lei în plus, după taxe și comision, și tot ai sala plină.`,
      `You're underpricing: based on ${p.method === "pickup" ? `the sales curve of ${p.basis.join(", ")}` : "the current pace"}, tickets run out around ${dm(dayOut)}, ${early} days before the event. A price 10% higher on the remaining ${fmt(left)} tickets would bring ~${fmt(extra)} RON more, after taxes and commission, and you still sell out.`) });
  }
  const cats = categoryForecast(e, now);
  const seated = !!e.venue_id; // sală cu locuri numerotate: categoriile sunt zone, nu valuri de preț
  const slow: typeof cats = [];
  const firstOut = cats.filter((c) => c.soldOutOn && c.sold < c.capacity).sort((a, b) => a.soldOutOn!.localeCompare(b.soldOutOn!))[0]?.name;
  for (const c of cats) {
    if (c.sold >= c.capacity && c.capacity) out.push({ tone: "ok", text: seated ? tr(`${c.name} e sold-out. E zona cea mai cerută: la evenimentul următor, prețul ei poate crește.`, `${c.name} is sold out. It's the most wanted zone: at the next event its price can go up.`) : tr(`${c.name} e sold-out. Poți deschide o categorie nouă sau crește prețul la următoarea.`, `${c.name} is sold out. Open a new category or raise the price on the next one.`) });
    else if (c.soldOutOn && seated && c.name !== firstOut) continue;
    else if (c.soldOutOn && seated) out.push({ tone: "warn", text: tr(`${c.name} se umple prima: se termină în jur de ${dm(c.soldOutOn)} (${fmt(c.pct)}% vândut). E zona cerută; pentru locurile rămase din ea, prețul poate urca.`, `${c.name} fills up first: it sells out around ${dm(c.soldOutOn)} (${fmt(c.pct)}% sold). It's the zone in demand; its remaining seats can go up in price.`) });
    else if (c.soldOutOn) {
      // Valuri de preț: după val vine categoria imediat mai scumpă; dacă nu e, un val final pentru ultimele zile.
      const next = cats.filter((x) => x.price > c.price).sort((a, b) => a.price - b.price)[0];
      const daysBefore = Math.max(0, Math.round((at(e.starts_at) - at(c.soldOutOn)) / DAY));
      out.push({ tone: "warn", text: next
        ? tr(`${c.name} (${fmt(c.price)} lei) se termină în jur de ${dm(c.soldOutOn)}. De atunci, cine cumpără plătește ${next.name} (${fmt(next.price)} lei): pune-o în vânzare pe toate platformele din aceeași zi, ca vânzarea să nu se oprească.`, `${c.name} (${fmt(c.price)} RON) sells out around ${dm(c.soldOutOn)}. From then on, buyers pay for ${next.name} (${fmt(next.price)} RON): put it on sale on every platform the same day so sales don't stop.`)
        : tr(`${c.name} se termină în jur de ${dm(c.soldOutOn)}, cu ${daysBefore} de zile înainte. Pregătește un val final mai scump (ex. +15%) pentru cererea din ultimele zile.`, `${c.name} sells out around ${dm(c.soldOutOn)}, ${daysBefore} days before. Get a final, pricier wave ready (e.g. +15%) for last-minute demand.`) });
    } else if (c.pct < 25 && p.daysLeft > 0 && p.daysLeft < 21 && c.capacity) slow.push(c);
  }
  if (slow.length) {
    const empty = slow.reduce((a, c) => a + (c.capacity - c.sold), 0);
    const worst = [...slow].sort((a, b) => a.pct - b.pct)[0];
    const list = slow.map((c) => `${c.name} ${fmt(c.pct)}%`).join(", ");
    out.push({ tone: "bad", text: tr(
      `${slow.length === 1 ? `${slow[0].name} merge greu` : `${slow.length} categorii merg greu`} cu ${p.daysLeft} ${p.daysLeft === 1 ? "zi" : "zile"} înainte: ${list}. Azi sunt ${fmt(empty)} locuri nevândute. Începe cu ${worst.name}: o reducere țintită acolo umple sala fără să atingă prețul celorlalte.`,
      `${slow.length === 1 ? `${slow[0].name} is selling slowly` : `${slow.length} categories are selling slowly`} with ${p.daysLeft} ${p.daysLeft === 1 ? "day" : "days"} to go: ${list}. ${fmt(empty)} seats are unsold today. Start with ${worst.name}: a targeted discount there fills the hall without touching the other prices.`) });
  }
  const pt = platformTrends(e, p.points.at(-1)!.day);
  if (pt.length > 1 && pt[0].week) out.push({ tone: "info", text: tr(`${pt[0].name} aduce ${fmt(pt[0].share)}% din vânzările săptămânii.`, `${pt[0].name} brings ${fmt(pt[0].share)}% of this week's sales.`) });
  const fast = pt.filter((x) => x.growth != null && x.prev >= 5).sort((a, b) => b.growth! - a.growth!)[0];
  if (fast && fast.growth! > 25) out.push({ tone: "ok", text: tr(`${fast.name} a crescut cu ${fmt(fast.growth!)}% într-o săptămână.`, `${fast.name} grew ${fmt(fast.growth!)}% in a week.`) });
  const wd = weekdayMix(e.id);
  const best = [...wd].sort((a, b) => b.t - a.t)[0];
  const avg = wd.reduce((a, d) => a + d.t, 0) / 7;
  if (p.points.length >= 28 && best.t > avg * 1.3) out.push({ tone: "info", text: tr(`${best.day[0].toUpperCase()}${best.day.slice(1)} e ziua cea mai bună (${fmt((best.t / Math.max(1, avg) - 1) * 100)}% peste medie). Programează anunțurile și reclamele pentru ea.`, `${best.day} is the best day (${fmt((best.t / Math.max(1, avg) - 1) * 100)}% above average). Schedule announcements and ads for it.`) });
  for (const mo of metaOf(e).momente ?? []) {
    const rows = perDay(e.id);
    const before = windowSum(rows, iso(at(mo.data) - DAY), 3).t / 3;
    const after = windowSum(rows, iso(at(mo.data) + 2 * DAY), 3).t / 3;
    if (before > 0 && at(mo.data) + 2 * DAY <= at(now)) {
      const g = ((after - before) / before) * 100;
      out.push({ tone: g > 0 ? "ok" : "info", text: tr(`„${mo.eticheta}” (${dm(mo.data)}): ${g >= 0 ? "+" : "−"}${fmt(Math.abs(g))}% bilete pe zi în cele 3 zile de după, față de cele 3 dinainte.`, `“${mo.eticheta}” (${dm(mo.data)}): ${g >= 0 ? "+" : "−"}${fmt(Math.abs(g))}% tickets a day in the 3 days after, vs the 3 days before.`) });
    }
  }
  if (cmp) {
    const mine = curveByT(e).at(-1);
    const other = curveByT(cmp);
    const same = mine && other.filter((x) => x.t <= mine.t).at(-1);
    if (mine && same) {
      const d = mine.pct - same.pct;
      out.push({ tone: d >= 0 ? "ok" : "warn", text: tr(`Față de ${cmp.name}, la ${-mine.t} zile înainte: ${fmt(mine.pct)}% din sală vs ${fmt(same.pct)}% (${d >= 0 ? "+" : "−"}${fmt(Math.abs(d))} puncte).`, `Vs ${cmp.name}, ${-mine.t} days out: ${fmt(mine.pct)}% of capacity vs ${fmt(same.pct)}% (${d >= 0 ? "+" : "−"}${fmt(Math.abs(d))} points).`) });
    } else if (mine && other.length) {
      const fin = other.at(-1)!;
      out.push({ tone: "info", text: tr(`${cmp.name} a pornit vânzarea cu ${-other[0].t} zile înainte și a încheiat la ${fmt(fin.pct)}% din sală (${fmt(fin.sold)} bilete). Tu ești la ${fmt(mine.pct)}% cu ${-mine.t} zile înainte.`, `${cmp.name} went on sale ${-other[0].t} days out and finished at ${fmt(fin.pct)}% of capacity (${fmt(fin.sold)} tickets). You're at ${fmt(mine.pct)}% with ${-mine.t} days to go.`) });
    }
  }
  return out;
}

/** Toate rândurile confirmate, pentru export (CSV). */
export function exportLines(eventId: string) {
  return getDb()
    .prepare(
      `SELECT l.sold_on, p.name platform, l.category, l.unit_price, l.tickets, l.gross, l.commission, l.currency, r.received_at
       FROM sales_lines l ${CONFIRMED} LEFT JOIN platforms p ON p.id = l.platform_id WHERE l.event_id = ? ORDER BY l.sold_on, p.name`,
    )
    .all(eventId) as { sold_on: string | null; platform: string; category: string | null; unit_price: number | null; tickets: number; gross: number; commission: number | null; currency: string; received_at: string }[];
}

/** Ținta organizatorului: bilete și/sau lei. Gol = înapoi la capacitate. */
export function setTarget(eventId: string, t: { bilete: number | null; lei: number | null }) {
  for (const v of [t.bilete, t.lei]) if (v != null && (!Number.isFinite(v) || v < 0)) throw new Error(tr("Ținta trebuie să fie un număr pozitiv.", "The target must be a positive number."));
  saveMeta(eventId, (m) => { m.tinta = { ...(t.bilete ? { bilete: Math.round(t.bilete) } : {}), ...(t.lei ? { lei: Math.round(t.lei) } : {}) }; });
}

/** Un moment de marketing (anunț line-up, campanie, schimbare de preț), marcat pe grafic și măsurat în observații. */
export function addMoment(eventId: string, mo: Moment) {
  const eticheta = mo.eticheta.trim().slice(0, 60);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(mo.data)) throw new Error(tr("Alege data momentului.", "Choose the date of the moment."));
  if (eticheta.length < 2) throw new Error(tr("Scrie ce s-a întâmplat (ex. „Anunț headliner”).", "Describe what happened (e.g. “Headliner announced”)."));
  saveMeta(eventId, (m) => { m.momente = [...(m.momente ?? []), { data: mo.data, eticheta }].sort((a, b) => a.data.localeCompare(b.data)).slice(-20); });
}

export function removeMoment(eventId: string, index: number) {
  saveMeta(eventId, (m) => { m.momente = (m.momente ?? []).filter((_, i) => i !== index); });
}
