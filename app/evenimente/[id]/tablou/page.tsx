import Link from "next/link";
import "../../../styles/pages/tablou.css";
import { Header } from "@/components/Header";
import { Pager } from "@/components/Pager";
import { getEvent, requireEvent, pill } from "@/server/events";
import { computeDeclarations } from "@/server/calc/declaratii";
import { decont } from "@/server/calc/decont";
import { allPlatforms, categorySales, dailySeries, eventCurrency, eventTotals, lastReportByPlatform, latestLines, metaOf, platformSales, reports, reportState, soldByCategoryPlatform } from "@/server/calc/sales";
import { convert } from "@/server/fx";
import { BASE, currenciesOf, unit } from "@/money";
import { getVenue, seatsOf } from "@/server/venues";
import { daysBetween, dayMonth, lei, lei2, money, moneyList, num1, signed } from "@/components/format";
import { today } from "@/server/legal/rules";
import { categoryForecast, comparables, curveByT, observations, pace, platformTrends, weekdayMix } from "@/server/calc/insights";

import { targetAction, momentAction, removeMomentAction, revokeShareAction, weeklyReportAction, removeWeeklyAction, sendNowAction } from "./actions";
import { getDb } from "@/server/db";
import { plural, t } from "@/i18n";
import { shareToken, SHARE_SCOPES } from "@/server/public-link";
import { periodOf, previous, stats } from "@/server/calc/perioade";
import { PeriodCompare } from "@/components/PeriodCompare";
import { launchSummary } from "@/server/publicare";
import { currentUser } from "@/server/session";

export const dynamic = "force-dynamic";

const scopeName = (sc: string) => (sc === "bilete" ? t("doar bilete", "tickets only") : sc === "vanzari" ? t("vânzări", "sales") : t("complet", "full"));

const RANGES = ["1", "7", "30", "0"] as const;
const rangeLabel = (v: string) => ({ "1": t("Azi", "Today"), "7": t("7 zile", "7 days"), "30": t("30 de zile", "30 days"), "0": t("Toată vânzarea", "All time") })[v];
const KIND = (): Record<string, string> => ({ link: t("link public", "public link"), pdf: "PDF", xls: "XLS", captura: t("captură", "screenshot"), manual: t("de mână", "manual") });
const PAGE = 8;
const colorOf = (c: string | null) => c ?? "var(--accent)";

function Spark({ values, color }: { values: number[]; color: string }) {
  if (values.length < 2) return null;
  const max = Math.max(...values) || 1;
  const pts = values.map((v, i) => `${((i / (values.length - 1)) * 72).toFixed(1)},${(28 - (v / max) * 24).toFixed(1)}`).join(" ");
  return <svg viewBox="0 0 72 30" aria-hidden="true"><polyline fill="none" stroke={color} strokeWidth="2" points={pts} /></svg>;
}

export default async function Tablou({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ zile?: string; unit?: string; p?: string; vs?: string; eroare?: string; per?: string; de?: string; pana?: string }> }) {
  const { id } = await params;
  const sp = await searchParams;
  const event = await requireEvent(id);
  const range = RANGES.some((v) => v === sp.zile) ? Number(sp.zile) : 30;
  const unitSel = sp.unit === "bilete" ? "tickets" : "gross";
  const page = Math.max(1, Number(sp.p) || 1);

  const rep = computeDeclarations(id);
  // Cifrele de vânzare sunt în moneda evenimentului (vânzările în altă monedă, la cursul BNR din ziua lor);
  // taxele (Declarații) sunt mereu în lei.
  const cur = eventCurrency(event);
  const totals = eventTotals(event);
  const plats = platformSales(event, cur);
  const foreign = currenciesOf(totals.by).filter((c) => c !== cur);
  const dec = decont(event);
  const platforms = allPlatforms();
  const pcolor = (pid: string) => colorOf(platforms.find((p) => p.id === pid)?.color ?? null);
  const pname = (pid: string) => platforms.find((p) => p.id === pid)?.name ?? pid;
  const ord = (pid: string) => platforms.findIndex((p) => p.id === pid);
  const series = dailySeries(id, range, cur);
  series.series.sort((a, b) => ord(a.pid) - ord(b.pid));
  const all = dailySeries(id, 0, cur);
  const cats = categorySales(event);
  const lastRep = lastReportByPlatform(id);
  const toReview = reports({ eventId: id, status: "de_verificat" });
  const lines = latestLines(id, PAGE, (page - 1) * PAGE);
  const now = today();
  const lastUpdate = Object.values(lastRep).map((r) => r.received_at).sort().pop();
  const daysLeft = daysBetween(now, event.starts_at);

  // KPI: ultima zi raportată și evoluția (cumulat) pentru sparkline-uri
  const dayTotals = all.days.map((_, i) => all.series.reduce((a, s) => a + s.gross[i], 0));
  const dayTickets = all.days.map((_, i) => all.series.reduce((a, s) => a + s.tickets[i], 0));
  const cum = (xs: number[]) => xs.slice(-8);
  const lastDay = dayTotals[dayTotals.length - 1] ?? 0;
  const taxesKnown = rep.gaps === 0;
  // Netul cere taxele (în lei) în moneda evenimentului: aceeași monedă, sau convertite la cursul de azi.
  const taxesInCur = !taxesKnown ? null : cur === BASE ? rep.dueTotal : (() => { const c = convert(rep.dueTotal, BASE, cur, now); return c.ok ? c.amount : null; })();
  const net = taxesInCur == null || totals.gaps.length ? null : totals.gross - taxesInCur - totals.commission;

  // Vânzări pe zile, bare stivuite
  const W = 900, H = 210;
  const n = series.days.length;
  const stack = series.days.map((_, i) => series.series.map((s) => s[unitSel][i]));
  const peakVal = Math.max(1, ...stack.map((xs) => xs.reduce((a, b) => a + b, 0)));
  const peakIdx = stack.findIndex((xs) => xs.reduce((a, b) => a + b, 0) === peakVal);
  const bw = n ? (W / n) * 0.62 : 0;
  const ticksEvery = Math.max(1, Math.round(n / 5));

  // Sala cu loc numerotat: fiecare loc din hartă, colorat după platforma care l-a vândut (rândurile din față se vând întâi).
  const capacity = event.capacity ?? 0;
  const venue = getVenue(event.venue_id);
  const seats = venue ? seatsOf(venue.zones) : [];
  const owner = new Array<string | null>(seats.length).fill(null);
  if (venue) {
    let s = 11;
    const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
    const sold = soldByCategoryPlatform(id);
    venue.zones.forEach((z, zi) => {
      const idx = seats.map((x, i) => [i, x] as const).filter(([, x]) => x.zone === zi);
      const order = idx.map(([i, x]) => [i, x.row / z.rows + rnd() * 0.7] as const).sort((p, q) => p[1] - q[1]).map((x) => x[0]);
      const buyers = plats.flatMap((p) => new Array<string>(sold.find((x) => x.category === z.name && x.platform === p.platformId)?.tickets ?? 0).fill(p.platformId))
        .map((pid) => [pid, rnd()] as const).sort((p, q) => p[1] - q[1]).map((x) => x[0]);
      buyers.slice(0, order.length).forEach((pid, k) => { owner[order[k]] = pid; });
    });
  }
  const box = seats.reduce((b, p) => ({ x0: Math.min(b.x0, p.x), x1: Math.max(b.x1, p.x), y0: Math.min(b.y0, p.y) }), { x0: 0, x1: 0, y0: 0 });
  const viewBox = `${(box.x0 - 6).toFixed(0)} ${(box.y0 - 6).toFixed(0)} ${(box.x1 - box.x0 + 12).toFixed(0)} ${(-box.y0 + 14).toFixed(0)}`;

  // Fără loc numerotat: cum se umple locul. 200 de pătrățele, fiecare o parte egală din capacitate.
  const CELLS = 200;
  const per = capacity / CELLS;
  const last7 = dayTickets.slice(-7).reduce((a, b) => a + b, 0) / Math.max(1, Math.min(7, dayTickets.length));
  const upcoming = daysLeft > 0;
  const projected = upcoming ? Math.min(capacity, totals.tickets + last7 * daysLeft) : totals.tickets;
  const soldOutIn = last7 > 0 && capacity > totals.tickets ? Math.ceil((capacity - totals.tickets) / last7) : null;
  const cells: (string | "proj" | null)[] = [];
  if (capacity) {
    for (const p of plats) for (let j = 0; j < Math.round(p.tickets / per) && cells.length < CELLS; j++) cells.push(p.platformId);
    while (cells.length < Math.min(CELLS, Math.round(projected / per))) cells.push("proj");
    while (cells.length < CELLS) cells.push(null);
  }
  const free = Math.max(0, capacity - totals.tickets);

  // Ritm: cumulat, prognoză, țintă, altă ediție aliniată pe zile până la eveniment, momente de marketing.
  const pc = pace(event, now);
  const cmpList = comparables(event).slice(0, 4);
  const chosen = sp.vs && sp.vs !== "niciuna" ? getEvent(sp.vs) : undefined;
  const cmp = sp.vs === "niciuna" ? null : (chosen && chosen.owner_id === event.owner_id ? chosen : null) ?? cmpList.find((c) => c.score >= 5)?.e ?? null;
  // Alertele întâi, apoi veștile bune, apoi informațiile.
  const RANK = { bad: 0, warn: 1, ok: 2, info: 3 } as const;
  const obs = observations(event, now, cmp).map((o, i) => ({ o, i })).sort((a, b) => RANK[a.o.tone] - RANK[b.o.tone] || a.i - b.i).map((x) => x.o);
  const moments = metaOf(event).momente ?? [];
  const catF = categoryForecast(event, now);
  const wd = weekdayMix(id);
  const wdMax = Math.max(1, ...wd.map((d) => d.t));
  const pTrend = pc.points.length ? platformTrends(event, pc.points[pc.points.length - 1].day) : [];
  const RW = 900, RH = 250, PAD = 26;
  const firstDay = pc.points[0]?.day ?? now;
  const eventDay = event.starts_at.slice(0, 10);
  const span = Math.max(1, daysBetween(firstDay, eventDay));
  const cmpCurve = cmp ? curveByT(cmp).map((c) => ({ day: new Date(Date.parse(eventDay) + c.t * 86400000).toISOString().slice(0, 10), t: (c.pct / 100) * (capacity || pc.target || 1) })).filter((c) => c.day >= firstDay) : [];
  const yMax = Math.max(1, pc.target, capacity, pc.projected, ...cmpCurve.map((c) => c.t)) * 1.06;
  const X = (d: string) => PAD + (Math.max(0, Math.min(span, daysBetween(firstDay, d))) / span) * (RW - PAD * 2);
  const Y = (v: number) => RH - 18 - (v / yMax) * (RH - 34);
  const path = (pts: { day: string; t: number }[]) => pts.map((p, i) => `${i ? "L" : "M"}${X(p.day).toFixed(1)},${Y(p.t).toFixed(1)}`).join(" ");
  const actualPath = path(pc.points);
  const areaPath = pc.points.length ? `${actualPath} L${X(pc.points[pc.points.length - 1].day).toFixed(1)},${Y(0).toFixed(1)} L${X(firstDay).toFixed(1)},${Y(0).toFixed(1)} Z` : "";
  const fcPath = pc.forecast.length ? path([pc.points[pc.points.length - 1], ...pc.forecast]) : "";
  const onTrack = pc.rateNeeded == null || pc.rate7 >= pc.rateNeeded;
  const wk = pc.prevWeek.t ? ((pc.week.t - pc.prevWeek.t) / pc.prevWeek.t) * 100 : null;
  const TONE: Record<string, string> = { ok: "var(--ok)", warn: "var(--amb)", bad: "var(--bad)", info: "var(--m)" };

  // Comparație pe perioade: perioada aleasă față de cea anterioară de aceeași lungime.
  const perKind = ["7", "30", "luna", "90", "custom"].includes(sp.per ?? "") ? sp.per! : "7";
  const curP = periodOf(perKind, now, sp.de, sp.pana);
  const pcCur = stats([id], curP), pcPrev = stats([id], previous(curP));
  const nextN = Math.min(pcCur.days, pc.forecast.length);
  const pcNext = nextN && perKind !== "custom" ? { days: nextN, tickets: pc.forecast[nextN - 1].t - pc.sold, gross: (pc.forecast[nextN - 1].t - pc.sold) * pc.avgPrice } : null;

  // De rezolvat
  type Todo = { href: string; ic: string; tone: "p" | "a" | "o"; title: string; sub: string; tag: string; tagTone: string };
  const todos: Todo[] = [];
  for (const p of dec.platforms.filter((x) => x.status === "diferenta")) {
    todos.push({ href: `/evenimente/${id}/decont`, ic: "!", tone: "p", title: t(`${p.name} a reținut ${money(-p.diff, p.currency)} în plus`, `${p.name} kept ${money(-p.diff, p.currency)} too much`), sub: t("Mailul de reclamație e gata scris", "The claim email is ready to send"), tag: t("decont", "settlement"), tagTone: "bad" });
  }
  for (const r of toReview) {
    const ask = reportState(r) === "intrebare";
    todos.push({
      href: `/evenimente/${id}/rapoarte?f=rezolvat`, ic: ask ? "?" : "!", tone: "a",
      title: `${pname(r.platform_id)}: ${ask ? t("o categorie nouă de potrivit", "a new category to match") : t("raportul nu se adună", "the report doesn't add up")}`,
      sub: ask ? t("Alegi o dată, ținem minte pentru data viitoare", "Choose once and we'll remember it next time") : t("Îl citim din nou sau ceri altul de la platformă", "We re-read it, or you ask the platform for a new one"),
      tag: t("raport", "report"), tagTone: "warn",
    });
  }
  if (rep.gaps) {
    todos.push({ href: `/evenimente/${event.id}/declaratii`, ic: String(rep.gaps), tone: "a", title: t(`${rep.gaps} declarații în pregătire`, `${rep.gaps} tax returns being prepared`), sub: t("Le completăm noi din sursele oficiale; nu ai nimic de făcut", "We complete them from official sources; nothing for you to do"), tag: t("declarații", "taxes"), tagTone: "warn" });
  }
  for (const p of dec.platforms.filter((x) => x.status === "fara_contract")) {
    todos.push({ href: `/evenimente/${id}/decont`, ic: "%", tone: "o", title: t(`${p.name}: lipsește comisionul din contract`, `${p.name}: contract commission missing`), sub: t("Fără el nu putem verifica decontul", "We need it to check the settlement"), tag: "contract", tagTone: "" });
  }
  // Lansarea: canalele care nu vând încă (cerute, configurate sau respinse).
  const launch = upcoming ? launchSummary(event, (await currentUser())?.id ?? 0, now) : null;
  if (launch?.notLive.length) {
    todos.push({ href: `/evenimente/${id}/anunta#lansare`, ic: String(launch.notLive.length), tone: "a", title: t(`${launch.notLive.join(", ")}: nu e încă live`, `${launch.notLive.join(", ")}: not live yet`), sub: launch.blocking ? t(`${launch.blocking} lucruri de rezolvat înainte de publicare`, `${launch.blocking} things to fix before publishing`) : t("Pune linkul de bilete când platforma confirmă", "Add the ticket link once the platform confirms"), tag: t("lansare", "launch"), tagTone: "warn" });
  }

  const q = (o: Record<string, string | number | undefined>) => {
    const u = new URLSearchParams();
    const m = { zile: range === 30 ? undefined : range, unit: unitSel === "tickets" ? "bilete" : undefined, p: page > 1 ? page : undefined, vs: sp.vs, ...o };
    for (const [k, v] of Object.entries(m)) if (v !== undefined && v !== "") u.set(k, String(v));
    const str = u.toString();
    return str ? `?${str}` : "?";
  };
  const pages = Math.max(1, Math.ceil(lines.total / PAGE));

  return (
    <>
      <Header event={pill(event)} active="tablou" />
      <div className="wrap pg-tablou">
        <div className="ph">
          <div>
            <h1>{t("Tablou", "Dashboard")}</h1>
            <p>
              {lastUpdate
                ? t(`Actualizat ${dayMonth(lastUpdate)} la ${lastUpdate.slice(11, 16)}, din ${Object.keys(lastRep).length} ${plural(Object.keys(lastRep).length, ["sursă", "surse"], ["", ""])}.`,
                    `Updated ${dayMonth(lastUpdate)} at ${lastUpdate.slice(11, 16)}, from ${Object.keys(lastRep).length} ${plural(Object.keys(lastRep).length, ["", ""], ["source", "sources"])}.`)
                : t("Niciun raport încă.", "No reports yet.")}
              {daysLeft > 0
                ? t(` Mai sunt ${daysLeft} ${daysLeft === 1 ? "zi" : "zile"} până la eveniment.`, ` ${daysLeft} ${daysLeft === 1 ? "day" : "days"} to go.`)
                : daysLeft === 0 ? t(" Evenimentul e azi.", " The event is today.") : t(" Evenimentul a avut loc.", " The event has taken place.")}
            </p>
          </div>
        </div>
        <div className="toolbar">
          <div className="seg">
            {RANGES.map((v) => (
              <Link key={v} href={q({ zile: v === "30" ? undefined : v, p: undefined })} className={String(range) === v ? "on" : undefined}>{rangeLabel(v)}</Link>
            ))}
          </div>
          {plats.map((p) => (
            <span key={p.platformId} className="chip on"><i className="dot" style={{ background: colorOf(p.color) }} />{p.name}</span>
          ))}
          <span className="sp" />
          <a className="btn ghost" href={`/evenimente/${id}/tablou/export`}>{t("Export CSV", "Export CSV")}</a>
          <Link className="btn" href={`/evenimente/${id}/rapoarte`}>{t("Importă raport", "Import report")}</Link>
        </div>

        <div className="kpis">
          <div className="kpi">
            <span>{t("Încasat brut", "Gross sales")}</span><b>{lei(totals.gross)}<small>{unit(cur)}</small></b>
            <em className="up">
              {totals.gaps.length
                ? t(`fără ${foreign.map((c) => money(totals.by[c], c)).join(", ")}: lipsește cursul BNR`, `excluding ${foreign.map((c) => money(totals.by[c], c)).join(", ")}: BNR rate missing`)
                : foreign.length ? t(`din care ${foreign.map((c) => money(totals.by[c], c)).join(", ")}, la cursul BNR`, `incl. ${foreign.map((c) => money(totals.by[c], c)).join(", ")} at the BNR rate`)
                : t(`${signed(lastDay)} în ultima zi`, `${signed(lastDay)} on the last day`)}
            </em>
            <Spark values={cum(dayTotals)} color="#5FE0B5" />
          </div>
          <div className="kpi"><span>{t("Bilete vândute", "Tickets sold")}</span><b>{lei(totals.tickets)}{capacity ? <small>/{lei(capacity)}</small> : null}</b><em className="up">{capacity ? t(`${num1((totals.tickets / capacity) * 100)}% din sală`, `${num1((totals.tickets / capacity) * 100)}% of capacity`) : t("fără capacitate", "no capacity set")}</em><Spark values={cum(dayTickets)} color="#5FE0B5" /></div>
          {taxesKnown ? (
            <div className="kpi"><span>{t("Taxe datorate", "Taxes due")}</span><b>{lei(rep.dueTotal)}<small>{unit("RON")}</small></b><em>{rep.totals.gross ? t(`${num1((rep.dueTotal / rep.totals.gross) * 100)}% din brut`, `${num1((rep.dueTotal / rep.totals.gross) * 100)}% of gross`) : ""}</em></div>
          ) : (
            <Link className="kpi" href={`/evenimente/${id}/declaratii`}><span>{t("Taxe datorate", "Taxes due")}</span><b>{rep.dueTotal ? lei(rep.dueTotal) : "—"}{rep.dueTotal ? <small>{t("lei, parțial", "RON, partial")}</small> : null}</b><em>{rep.gaps ? t(`${rep.gaps} declarații în pregătire`, `${rep.gaps} tax returns being prepared`) : t("toate declarațiile calculate", "all tax returns calculated")}</em></Link>
          )}
          <div className="kpi"><span>{t("Net estimat", "Estimated net")}</span><b>{net == null ? "—" : lei(net)}{net == null ? null : <small>{unit(cur)}</small>}</b><em>{net == null ? t("după ce sunt gata toate declarațiile", "once all tax returns are ready") : t("după taxe și comisioane", "after taxes and commissions")}</em></div>
          {dec.toRecover > 0 ? (
            <Link className="kpi hot" href={`/evenimente/${id}/decont`}><span>{t("De recuperat", "To recover")}</span><b>{lei(dec.toRecover)}<small>{unit(cur)}</small></b><em className="dn">{currenciesOf(dec.toRecoverBy).some((c) => c !== cur) ? `${moneyList(dec.toRecoverBy)}, ` : ""}{dec.platforms.filter((p) => p.status === "diferenta").map((p) => p.name).join(", ")}, {t("comision greșit", "wrong commission")}</em></Link>
          ) : (
            <Link className="kpi" href={`/evenimente/${id}/decont`}><span>{t("De recuperat", "To recover")}</span><b>0<small>{unit(cur)}</small></b><em>{dec.waiting ? t(`${dec.waiting} viramente așteptate`, `${dec.waiting} payouts expected`) : t("deconturi corecte", "settlements match")}</em></Link>
          )}
        </div>


        {sp.eroare ? <p className="tag bad" style={{ marginBottom: 12 }}>{sp.eroare}</p> : null}
        <div className="g2" id="ritm">
          <div className="panel">
            <div className="ph2">
              <h3>{t("Ritm față de țintă", "Pace vs target")}</h3>
              <div className="r">
                <div className="seg">
                  {cmpList.map((c) => <Link key={c.e.id} scroll={false} href={q({ vs: c.e.id })} className={cmp?.id === c.e.id ? "on" : undefined}>vs {c.e.name.length > 22 ? `${c.e.name.slice(0, 21)}…` : c.e.name}</Link>)}
                  {cmpList.length ? <Link scroll={false} href={q({ vs: "niciuna" })} className={!cmp ? "on" : undefined}>{t("fără", "none")}</Link> : null}
                </div>
              </div>
            </div>
            <div className="pace-k">
              <div><span>{t("Ritm 7 zile", "7-day pace")}</span><b>{lei(Math.round(pc.rate7))}<small> {t("bilete/zi", "tickets/day")}</small></b>{wk != null ? <em className={wk >= 0 ? "up" : "dn"}>{signed(Math.round(wk))}% {t("vs săpt. trecută", "vs last week")}</em> : null}</div>
              <div><span>{t("Necesar pentru țintă", "Needed for target")}</span><b>{pc.rateNeeded == null ? "—" : lei(Math.ceil(pc.rateNeeded))}<small>{pc.rateNeeded == null ? "" : ` ${t("bilete/zi", "tickets/day")}`}</small></b><em className={onTrack ? "up" : "dn"}>{pc.rateNeeded == null ? (pc.daysLeft ? t("țintă atinsă", "target reached") : t("vânzare încheiată", "sales closed")) : onTrack ? t("pe drumul bun", "on track") : t("sub ritm", "behind pace")}</em></div>
              <div title={pc.method === "pickup" ? t(`După forma vânzărilor la: ${pc.basis.join(", ")}`, `Based on the sales curve of: ${pc.basis.join(", ")}`) : t("La ritmul ultimei săptămâni", "At last week's pace")}><span>{t("Prognoză la eveniment", "Forecast at event")}</span><b>{lei(Math.round(pc.projected))}<small>{pc.target ? ` / ${lei(pc.target)}` : ""}</small></b><em>{Math.round(pc.high) > Math.round(pc.low) ? t(`între ${lei(Math.round(pc.low))} și ${lei(Math.round(pc.high))} · `, `${lei(Math.round(pc.low))}–${lei(Math.round(pc.high))} · `) : ""}{pc.soldOutChance != null ? t(`sold-out: ${Math.round(pc.soldOutChance * 100)}% din scenarii`, `sell-out in ${Math.round(pc.soldOutChance * 100)}% of scenarios`) : pc.target ? t(`${Math.round((pc.projected / pc.target) * 100)}% din țintă`, `${Math.round((pc.projected / pc.target) * 100)}% of target`) : ""}</em></div>
              <div><span>{t("Preț mediu", "Average price")}</span><b>{lei2(pc.avgPrice)}<small> {unit(cur)}</small></b><em>{pc.targetLei ? t(`${Math.round((pc.gross / pc.targetLei) * 100)}% din ținta de ${money(pc.targetLei, cur)}`, `${Math.round((pc.gross / pc.targetLei) * 100)}% of the ${money(pc.targetLei, cur)} target`) : t(`${money(pc.gross, cur)} încasat`, `${money(pc.gross, cur)} taken`)}</em></div>
            </div>
            {pc.points.length ? (
              <svg className="pace" viewBox={`0 0 ${RW} ${RH}`} preserveAspectRatio="none" role="img" aria-label={t(`Bilete cumulate: ${pc.sold}, prognoză ${Math.round(pc.projected)}, țintă ${pc.target}`, `Cumulative tickets: ${pc.sold}, forecast ${Math.round(pc.projected)}, target ${pc.target}`)}>
                {[0.25, 0.5, 0.75].map((g) => <line key={g} x1={PAD} x2={RW - PAD} y1={Y(yMax * g)} y2={Y(yMax * g)} stroke="#2E2735" />)}
                {capacity && capacity !== pc.target ? <><line x1={PAD} x2={RW - PAD} y1={Y(capacity)} y2={Y(capacity)} stroke="#635A6C" strokeDasharray="2 4" /><text x={RW - PAD} y={Y(capacity) - 5} textAnchor="end" fill="#635A6C" fontSize="11">{t("capacitate", "capacity")} {lei(capacity)}</text></> : null}
                {pc.target ? <><line x1={PAD} x2={RW - PAD} y1={Y(pc.target)} y2={Y(pc.target)} stroke="var(--amb)" strokeDasharray="6 5" /><text x={RW - PAD} y={Y(pc.target) + 14} textAnchor="end" fill="var(--amb)" fontSize="11">{t("țintă", "target")} {lei(pc.target)}</text></> : null}
                {cmpCurve.length > 1 ? <path d={path(cmpCurve)} fill="none" stroke="#8A8194" strokeWidth="1.6" strokeDasharray="1 0" opacity=".7" /> : null}
                <path d={areaPath} fill="var(--accent)" opacity=".12" />
                <path d={actualPath} fill="none" stroke="var(--accent)" strokeWidth="2.6" />
                {fcPath ? <path d={fcPath} fill="none" stroke="var(--accent)" strokeWidth="2" strokeDasharray="5 5" opacity=".8" /> : null}
                {moments.filter((mo) => mo.data >= firstDay && mo.data <= eventDay).map((mo, i) => {
                  // Etichetele momentelor: pe rânduri diferite, în jos de la marginea de sus, cu fundal, ca să nu se suprapună.
                  const x = X(mo.data), y = RH - 30 - i * 18, w = mo.eticheta.length * 6.2 + 12, right = x + w + 8 > RW;
                  return (
                    <g key={i}>
                      <line x1={x} x2={x} y1={24} y2={RH - 18} stroke="var(--pink)" strokeDasharray="2 4" opacity=".6" />
                      <circle cx={x} cy={Y(pc.points.find((p) => p.day >= mo.data)?.t ?? 0)} r="4" fill="var(--pink)" />
                      <rect x={right ? x - w - 6 : x + 6} y={y - 12} width={w} height={17} rx="4" fill="#1B1520" stroke="var(--pink)" strokeOpacity=".5" />
                      <text x={(right ? x - w - 6 : x + 6) + 6} y={y} fill="var(--t)" fontSize="11">{mo.eticheta}</text>
                    </g>
                  );
                })}
                {pc.points.length ? <circle cx={X(pc.points[pc.points.length - 1].day)} cy={Y(pc.sold)} r="4.5" fill="var(--accent)" /> : null}
                <text x={PAD} y={RH - 3} fill="#635A6C" fontSize="11">{dayMonth(firstDay)}</text>
                <text x={RW - PAD} y={RH - 3} textAnchor="end" fill="#635A6C" fontSize="11">{dayMonth(eventDay)} · {t("eveniment", "event")}</text>
              </svg>
            ) : <p className="sub" style={{ padding: "40px 0" }}>{t("Curba apare după primul raport confirmat.", "The curve appears after the first confirmed report.")}</p>}
            <div className="leg">
              <span><i className="dot" style={{ background: "var(--accent)" }} />{t("vândut", "sold")}</span>
              {fcPath ? <span><i className="dot proj" />{pc.method === "pickup" ? t(`prognoză după forma vânzărilor la ${pc.basis.length} evenimente încheiate`, `forecast from the sales curve of ${pc.basis.length} past events`) : t("prognoză la ritmul ultimei săptămâni", "forecast at last week's pace")}</span> : null}
              {cmp && cmpCurve.length > 1 ? <span><i className="dot" style={{ background: "#8A8194" }} />{cmp.name}, {t("aliniat pe zile până la eveniment", "aligned on days to event")}</span> : null}
              {moments.length ? <span><i className="dot" style={{ background: "var(--pink)" }} />{t("momente de marketing", "marketing moments")}</span> : null}
            </div>
            <details className="pace-edit">
              <summary>{t("Ținta și momentele de marketing", "Target and marketing moments")}</summary>
              <div className="pace-forms">
                <form action={targetAction.bind(null, id)}>
                  <label>{t("Țintă bilete", "Ticket target")}<input name="bilete" inputMode="numeric" defaultValue={metaOf(event).tinta?.bilete ?? ""} placeholder={capacity ? String(capacity) : t("ex. 5000", "e.g. 5000")} /></label>
                  <label>{t("Țintă încasări", "Revenue target")} ({unit(cur)})<input name="lei" inputMode="numeric" defaultValue={metaOf(event).tinta?.lei ?? ""} placeholder={t("opțional", "optional")} /></label>
                  <button className="btn">{t("Salvează ținta", "Save target")}</button>
                </form>
                <form action={momentAction.bind(null, id)}>
                  <label>{t("Data", "Date")}<input type="date" name="data" defaultValue={now} /></label>
                  <label>{t("Ce s-a întâmplat", "What happened")}<input name="eticheta" placeholder={t("Anunț headliner, campanie Meta, tier 2…", "Headliner announced, Meta campaign, tier 2…")} maxLength={60} /></label>
                  <button className="btn">{t("Adaugă momentul", "Add moment")}</button>
                </form>
              </div>
              {moments.length ? (
                <ul className="moments">
                  {moments.map((mo, i) => (
                    <li key={i}><span>{dayMonth(mo.data)}</span>{mo.eticheta}<form action={removeMomentAction.bind(null, id, i)}><button className="x" aria-label={t(`Șterge ${mo.eticheta}`, `Remove ${mo.eticheta}`)}>×</button></form></li>
                  ))}
                </ul>
              ) : null}
            </details>
          </div>
          <div className="panel">
            <div className="ph2"><h3>{t("Ce se vede în cifre", "What the numbers say")}</h3><div className="r"><span className="tag">{obs.length}</span></div></div>
            <ul className="obs">
              {obs.slice(0, 5).map((o, i) => <li key={i}><i style={{ background: TONE[o.tone] }} />{o.text}</li>)}
            </ul>
            {obs.length > 5 ? (
              <details className="obs-more"><summary>{t(`încă ${obs.length - 5}`, `${obs.length - 5} more`)}</summary><ul className="obs">{obs.slice(5).map((o, i) => <li key={i}><i style={{ background: TONE[o.tone] }} />{o.text}</li>)}</ul></details>
            ) : null}
          </div>
        </div>

        <div className="g2">
          <div className="panel">
            <div className="ph2">
              <h3>{t("Vânzări pe zile", "Daily sales")}</h3>
              <div className="r"><div className="seg"><Link href={q({ unit: undefined })} scroll={false} className={unitSel === "gross" ? "on" : undefined}>{cur === "RON" ? t("Lei", "RON") : cur}</Link><Link href={q({ unit: "bilete" })} scroll={false} className={unitSel === "tickets" ? "on" : undefined}>{t("Bilete", "Tickets")}</Link></div></div>
            </div>
            {n ? (
              <svg id="bars" viewBox="0 0 900 230" preserveAspectRatio="none" role="img" aria-label={t("Vânzări zilnice pe platforme", "Daily sales by platform")}>
                {[1, 2, 3].map((g) => <line key={g} x1="0" x2={W} y1={H - (H * g) / 4} y2={H - (H * g) / 4} stroke="#2E2735" />)}
                {stack.map((vals, d) => {
                  const x = (d * W) / n + (W / n - bw) / 2;
                  let y = H;
                  return vals.map((v, i) => {
                    const hh = (v / peakVal) * H * 0.95;
                    y -= hh;
                    return <rect key={`${d}-${i}`} x={x.toFixed(1)} y={y.toFixed(1)} width={bw.toFixed(1)} height={hh.toFixed(1)} style={{ fill: pcolor(series.series[i].pid) }} />;
                  });
                })}
                {series.days.map((d, i) => (i % ticksEvery === 0 ? <text key={d} x={((i * W) / n + 4).toFixed(1)} y="228" fill="#635A6C" fontSize="11" fontFamily="Figtree">{dayMonth(d)}</text> : null))}
              </svg>
            ) : <p className="sub" style={{ padding: "40px 0" }}>{t("Niciun raport cu vânzări pe zile în perioada aleasă.", "No daily sales reported in this period.")}</p>}
            <div className="leg">
              {series.series.map((x) => <span key={x.pid}><i className="dot" style={{ background: pcolor(x.pid) }} />{pname(x.pid)}</span>)}
              {n > 1 ? <span style={{ marginLeft: "auto" }}>{t("Vârful", "Peak")}: {dayMonth(series.days[peakIdx])}, {unitSel === "gross" ? money(peakVal, cur) : `${lei(peakVal)} ${t("bilete", "tickets")}`}</span> : null}
            </div>
          </div>
          <div className="panel hall">
            {venue ? (
              <>
                <div className="ph2"><h3>{venue.name}</h3><div className="r"><span className="tag">{lei(free)} {t("libere", "available")}</span></div></div>
                <svg id="seats" viewBox={viewBox} role="img" aria-label={t(`Harta sălii ${venue.name}: ${totals.tickets} din ${capacity} locuri vândute`, `${venue.name} seat map: ${totals.tickets} of ${capacity} seats sold`)}>
                  {seats.map((p, i) => <circle key={i} cx={p.x.toFixed(1)} cy={p.y.toFixed(1)} r="2.4" style={{ fill: owner[i] ? pcolor(owner[i]!) : "#2E2735" }} />)}
                </svg>
                <div className="stage">{t("SCENA", "STAGE")}</div>
              </>
            ) : (
              <>
                <div className="ph2"><h3>{t("Bilete", "Tickets")}</h3><div className="r"><span className="tag">{lei(free)} {t("libere", "available")}</span></div></div>
                {capacity ? (
                  <>
                    <div className="fill-head">
                      <b>{Math.round((totals.tickets / capacity) * 100)}<small>%</small></b>
                      <span>
                        {t(`${lei(totals.tickets)} din ${lei(capacity)} de bilete, fără loc numerotat.`, `${lei(totals.tickets)} of ${lei(capacity)} tickets, general admission.`)}
                        {upcoming && last7 > 0
                          ? soldOutIn !== null && soldOutIn <= daysLeft
                            ? t(` La ritmul din ultima săptămână (${lei(Math.round(last7))} pe zi) se vând toate în ${soldOutIn} ${soldOutIn === 1 ? "zi" : "zile"}.`, ` At last week's pace (${lei(Math.round(last7))} a day) it sells out in ${soldOutIn} ${soldOutIn === 1 ? "day" : "days"}.`)
                            : t(` La ritmul din ultima săptămână (${lei(Math.round(last7))} pe zi) ajungi la ${Math.round((projected / capacity) * 100)}% până la eveniment.`, ` At last week's pace (${lei(Math.round(last7))} a day) you reach ${Math.round((projected / capacity) * 100)}% by the event.`)
                          : null}
                      </span>
                    </div>
                    <div className="waffle" role="img" aria-label={t(`${totals.tickets} din ${capacity} bilete vândute`, `${totals.tickets} of ${capacity} tickets sold`)}>
                      {cells.map((c, i) => <i key={i} className={c === "proj" ? "proj" : undefined} style={c && c !== "proj" ? { background: pcolor(c) } : undefined} />)}
                    </div>
                    <div className="leg">
                      <span>{t(`un pătrățel = ${lei(Math.round(per))} bilete`, `one square = ${lei(Math.round(per))} tickets`)}</span>
                      {upcoming && projected > totals.tickets ? <span><i className="dot proj" />{t("estimat până la eveniment", "forecast by the event")}</span> : null}
                    </div>
                  </>
                ) : <p className="sub">{t("Adaugă capacitatea ca să vezi cât s-a vândut din ea.", "Add the capacity to see how much of it has sold.")}</p>}
              </>
            )}
            {cats.length ? (
              <div className="cats">
                {cats.map((c) => (
                  <div key={c.name}><span>{c.name} · {money(c.price, cur)}</span><b>{lei(c.sold)}/{lei(c.capacity)}</b><i style={{ ["--p" as string]: `${Math.min(100, Math.round((c.sold / Math.max(1, c.capacity)) * 100))}%` }} /></div>
                ))}
              </div>
            ) : null}
          </div>
        </div>

        <div className="g3">
          <div className="panel">
            <div className="ph2"><h3>{t("Platforme", "Platforms")}</h3></div>
            <div className="scroll">
              <table className="dt">
                <thead><tr><th>{t("Platformă", "Platform")}</th><th className="l">{t("Sursă", "Source")}</th><th>{t("Bilete", "Tickets")}</th><th className="s">{t("Brut", "Gross")}</th><th>{t("Comision", "Commission")}</th><th>Net</th><th>{t("Pondere", "Share")}</th><th className="l">{t("Stare", "Status")}</th></tr></thead>
                <tbody>
                  {plats.map((p) => {
                    const other = currenciesOf(p.by).filter((c) => c !== cur);
                    const d = dec.platforms.find((x) => x.platformId === p.platformId);
                    const lr = lastRep[p.platformId];
                    const review = toReview.filter((r) => r.platform_id === p.platformId).length;
                    const bad = d?.status === "diferenta";
                    const share = totals.gross ? Math.round((p.gross / totals.gross) * 100) : 0;
                    return (
                      <tr key={p.platformId} className={bad ? "sel" : undefined}>
                        <td><i className="dot" style={{ background: colorOf(p.color) }} />{p.name}</td>
                        <td className="l">{lr ? KIND()[lr.source_kind] ?? lr.source_kind : "—"}{lr ? <span className="sub2">{dayMonth(lr.received_at)}</span> : null}</td>
                        <td>{lei(p.tickets)}</td>
                        <td>{lei(p.gross)}{other.length ? <span className="sub2">{other.map((c) => money(p.by[c], c)).join(" + ")}</span> : null}</td>
                        <td style={bad ? { color: "var(--bad)" } : undefined}>{p.gross ? num1((p.commission / p.gross) * 100) : 0}%</td>
                        <td>{lei(p.gross - p.commission)}</td>
                        <td><span className="mini"><i style={{ width: `${share}%` }} /></span>{share}%</td>
                        <td className="l">
                          {bad ? <span className="tag bad">{signed(d!.diff)} {unit(d!.currency)}</span>
                            : review ? <span className="tag warn">{review} {t("de verificat", "to review")}</span>
                            : lr?.source_kind === "link" ? <span className="tag ok">{t("sincronizat", "synced")}</span>
                            : <span className="tag ok">{t("corect", "correct")}</span>}
                        </td>
                      </tr>
                    );
                  })}
                  <tr>
                    <td><b>Total</b></td><td className="l" /><td><b>{lei(totals.tickets)}</b></td><td><b>{lei(totals.gross)}</b></td>
                    <td>{totals.gross ? num1((totals.commission / totals.gross) * 100) : 0}%</td><td><b>{lei(totals.gross - totals.commission)}</b></td><td /><td />
                  </tr>
                </tbody>
              </table>
            </div>
          </div>
          <div className="panel">
            <div className="ph2"><h3>{t("De rezolvat", "To do")}</h3><div className="r"><span className="tag">{todos.length}</span></div></div>
            <div className="todo">
              {todos.length ? todos.map((td, i) => (
                <Link key={i} href={td.href}><span className={`ic ${td.tone}`}>{td.ic}</span><div><b>{td.title}</b><span>{td.sub}</span></div><span className={`tag ${td.tagTone}`}>{td.tag}</span></Link>
              )) : <p className="sub">{t("Nimic de rezolvat.", "Nothing to do.")}</p>}
            </div>
          </div>
        </div>


        <PeriodCompare cur={pcCur} prev={pcPrev} kind={perKind} next={pcNext} href={(o) => `${q(o)}#perioade`} hidden={Object.fromEntries(Object.entries({ zile: sp.zile, unit: sp.unit, vs: sp.vs }).filter(([, v]) => v)) as Record<string, string>} />

        <div className="g3b">
          <div className="panel">
            <div className="ph2"><h3>{t("Categorii: când se termină", "Categories: when they sell out")}</h3></div>
            <table className="dt">
              <thead><tr><th className="l">{t("Categorie", "Category")}</th><th>{t("Vândut", "Sold")}</th><th>{t("Ritm/zi", "Per day")}</th><th className="l">Sold-out</th></tr></thead>
              <tbody>
                {catF.map((c) => (
                  <tr key={c.name}>
                    <td className="l">{c.name}<span className="sub2">{money(c.price, cur)}</span></td>
                    <td><span className="mini"><i style={{ width: `${Math.min(100, Math.round(c.pct))}%` }} /></span>{Math.round(c.pct)}%</td>
                    <td>{num1(c.rate)}</td>
                    <td className="l">{c.sold >= c.capacity && c.capacity ? <span className="tag ok">sold-out</span> : c.soldOutOn ? <span className="tag warn">~{dayMonth(c.soldOutOn)}</span> : <span className="sub2">{t("nu înainte de eveniment", "not before the event")}</span>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="panel">
            <div className="ph2"><h3>{t("Ziua săptămânii", "Day of the week")}</h3></div>
            <div className="wd">
              {wd.map((d) => <div key={d.day}><i style={{ height: `${Math.max(3, (d.t / wdMax) * 100)}%`, background: d.t === wdMax ? "var(--pink)" : undefined }} /><span>{t(d.day.slice(0, 2), d.day.slice(0, 3))}</span><b>{lei(d.t)}</b></div>)}
            </div>
          </div>
          <div className="panel">
            <div className="ph2"><h3>{t("Canale, ultimele 7 zile", "Channels, last 7 days")}</h3></div>
            <div className="ptr">
              {pTrend.map((p) => (
                <div key={p.pid}>
                  <span><i className="dot" style={{ background: colorOf(p.color) }} />{p.name}</span>
                  <b>{lei(p.week)}</b>
                  <em className={p.growth == null ? "" : p.growth >= 0 ? "up" : "dn"}>{p.growth == null ? t("nou", "new") : `${signed(Math.round(p.growth))}%`}</em>
                  <i className="bar" style={{ ["--p" as string]: `${Math.round(p.share)}%`, ["--c" as string]: colorOf(p.color) }} />
                </div>
              ))}
              {!pTrend.length ? <p className="sub">{t("Fără vânzări în ultima săptămână.", "No sales in the last week.")}</p> : null}
            </div>
          </div>
        </div>
        <div className="panel share" id="partajare">
          <div className="ph2"><h3>{t("Trimite raportul", "Share the report")}</h3><div className="r"><span className="sub">{t("fără cont, actualizat live; fiecare vede doar ce îi dai voie", "no account needed, updated live; each person sees only what you allow")}</span></div></div>
          <div className="share-grid">
            {SHARE_SCOPES.map((sc) => {
              const href = `/raport/${id}/${sc}/${shareToken(id, sc, metaOf(event).share_v ?? 1)}`;
              const who = {
                bilete: [t("Artiști, agenți, manageri", "Artists, agents, managers"), t("bilete, ritm, categorii; fără bani", "tickets, pace, categories; no money")],
                vanzari: [t("Sponsori, sală, parteneri", "Sponsors, venue, partners"), t("plus încasări și canale", "plus revenue and channels")],
                complet: [t("Co-promotori, investitori", "Co-promoters, investors"), t("plus bani: cont, platforme, taxe", "plus money: account, platforms, taxes")],
              }[sc];
              return <a key={sc} className="share-c" href={href} target="_blank" rel="noreferrer"><b>{who[0]}</b><span>{who[1]}</span><code>{href.slice(0, 34)}…</code></a>;
            })}
          </div>
          <div className="share-mail">
            <form action={weeklyReportAction.bind(null, id)}>
              <input name="email" type="email" placeholder={t("email@partener.ro", "email@partner.com")} required aria-label="Email" />
              <select name="scope" aria-label={t("Ce vede", "What they see")}>{SHARE_SCOPES.map((sc) => <option key={sc} value={sc}>{scopeName(sc)}</option>)}</select>
              <select name="freq" aria-label={t("Cât de des", "How often")}><option value="luni">{t("în fiecare luni", "every Monday")}</option><option value="zilnic">{t("zilnic", "daily")}</option></select>
              <button className="btn">{t("Programează", "Schedule")}</button>
            </form>
            <form action={revokeShareAction.bind(null, id)} className="rev"><button className="btn ghost sm">{t("Revocă toate linkurile", "Revoke all links")}</button></form>
          </div>
          {(metaOf(event).share_emails ?? []).length ? (
            <table className="dt subs">
              <tbody>
                {(metaOf(event).share_emails ?? []).map((x) => (
                  <tr key={x.email}>
                    <td className="l">{x.email}</td>
                    <td className="l"><span className="tag">{scopeName(x.scope)}</span></td>
                    <td className="l sub2">{x.freq === "zilnic" ? t("zilnic", "daily") : t("lunea", "Mondays")}{x.last ? t(` · ultimul pe ${dayMonth(x.last)}`, ` · last sent ${dayMonth(x.last)}`) : ""}</td>
                    <td><form action={sendNowAction.bind(null, id, x.email)}><button className="btn sm ghost">{t("Trimite acum", "Send now")}</button></form></td>
                    <td><form action={removeWeeklyAction.bind(null, id, x.email)}><button className="x" aria-label={t(`Oprește pentru ${x.email}`, `Stop for ${x.email}`)}>×</button></form></td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : null}
          {(() => {
            const m = getDb().prepare("SELECT subject, body, recipients, created_at FROM messages WHERE event_id = ? AND kind = 'raport_programat' ORDER BY id DESC LIMIT 1").get(id) as { subject: string; body: string; recipients: string; created_at: string } | undefined;
            return m ? (
              <details className="last-mail">
                <summary>{t("Ultimul email trimis", "Last email sent")}: <b>{m.subject}</b> <span className="sub2">{dayMonth(m.created_at)}</span></summary>
                <pre>{m.body}</pre>
              </details>
            ) : null;
          })()}
        </div>
        <div className="panel">
          <div className="ph2"><h3>{t("Ultimele vânzări", "Latest sales")}</h3></div>
          <div className="scroll">
            <table className="dt">
              <thead><tr><th className="l">{t("Data", "Date")}</th><th className="l">{t("Platformă", "Platform")}</th><th className="l">{t("Categorie", "Category")}</th><th>{t("Bilete", "Tickets")}</th><th>{t("Valoare", "Amount")}</th><th>{t("Comision", "Commission")}</th><th className="l">{t("Raport", "Report")}</th><th className="l">{t("Stare", "Status")}</th></tr></thead>
              <tbody>
                {lines.rows.map((l) => {
                  const d = dec.platforms.find((x) => x.platformId === l.platform_id);
                  const unsure = l.uncertain !== "[]";
                  return (
                    <tr key={l.id}>
                      <td className="l">{l.sold_on ? dayMonth(l.sold_on) : "—"}</td>
                      <td className="l"><i className="dot" style={{ background: pcolor(l.platform_id) }} />{pname(l.platform_id)}</td>
                      <td className="l">{l.category ?? "—"}{l.unit_price ? ` · ${money(l.unit_price, l.currency)}` : ""}</td>
                      <td>{lei(l.tickets)}</td>
                      <td>{money(l.gross, l.currency)}</td>
                      <td style={d?.status === "diferenta" ? { color: "var(--bad)" } : undefined}>{l.commission == null ? "—" : lei2(l.commission)}</td>
                      <td className="l">{l.file_path ?? `#${l.report_id}`}</td>
                      <td className="l">{l.status !== "confirmat" ? <span className="tag warn">{t("de verificat", "to review")}</span> : unsure ? <span className="tag warn">{t("nesigur", "uncertain")}</span> : <span className="tag ok">{t("confirmat", "confirmed")}</span>}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <div className="pager">
            <span>{lines.total ? t(`${(page - 1) * PAGE + 1}–${Math.min(lines.total, page * PAGE)} din ${lei(lines.total)} de rânduri`, `${(page - 1) * PAGE + 1}–${Math.min(lines.total, page * PAGE)} of ${lei(lines.total)} rows`) : t("Niciun rând de vânzare încă", "No sales rows yet")}</span>
            <Pager page={page} pages={pages} href={(p) => q({ p })} />
          </div>
        </div>
      </div>
    </>
  );
}
