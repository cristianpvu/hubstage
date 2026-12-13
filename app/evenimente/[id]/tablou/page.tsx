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
import { shareToken, SHARE_SCOPES } from "@/server/public-link";
import { periodOf, previous, stats } from "@/server/calc/perioade";
import { PeriodCompare } from "@/components/PeriodCompare";
import { launchSummary } from "@/server/publicare";
import { currentUser } from "@/server/session";

export const dynamic = "force-dynamic";

const RANGES = [["1", "Azi"], ["7", "7 zile"], ["30", "30 de zile"], ["0", "Toată vânzarea"]] as const;
const KIND: Record<string, string> = { link: "link public", pdf: "PDF", xls: "XLS", captura: "captură" };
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
  const range = RANGES.some(([v]) => v === sp.zile) ? Number(sp.zile) : 30;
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
  const cmp = sp.vs === "niciuna" ? null : (sp.vs ? getEvent(sp.vs) : null) ?? cmpList.find((c) => c.score >= 5)?.e ?? null;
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
    todos.push({ href: `/evenimente/${id}/decont`, ic: "!", tone: "p", title: `${p.name} a reținut ${money(-p.diff, p.currency)} în plus`, sub: "Mailul de reclamație e gata scris", tag: "decont", tagTone: "bad" });
  }
  for (const r of toReview) {
    const ask = reportState(r) === "intrebare";
    todos.push({ href: `/evenimente/${id}/rapoarte?f=rezolvat`, ic: ask ? "?" : "!", tone: "a", title: `${pname(r.platform_id)}: ${ask ? "o categorie nouă de potrivit" : "raportul nu se adună"}`, sub: ask ? "Alegi o dată, ținem minte pentru data viitoare" : "Îl citim din nou sau ceri altul de la platformă", tag: "raport", tagTone: "warn" });
  }
  if (rep.gaps) {
    todos.push({ href: `/evenimente/${event.id}/declaratii`, ic: String(rep.gaps), tone: "a", title: `${rep.gaps} declarații în pregătire`, sub: "Le completăm noi din sursele oficiale; nu ai nimic de făcut", tag: "declarații", tagTone: "warn" });
  }
  for (const p of dec.platforms.filter((x) => x.status === "fara_contract")) {
    todos.push({ href: `/evenimente/${id}/decont`, ic: "%", tone: "o", title: `${p.name}: lipsește comisionul din contract`, sub: "Fără el nu putem verifica decontul", tag: "contract", tagTone: "" });
  }
  // Lansarea: canalele care nu vând încă (cerute, configurate sau respinse).
  const launch = upcoming ? launchSummary(event, (await currentUser())?.id ?? 0, now) : null;
  if (launch?.notLive.length) {
    todos.push({ href: `/evenimente/${id}/anunta#lansare`, ic: String(launch.notLive.length), tone: "a", title: `${launch.notLive.join(", ")}: nu e încă live`, sub: launch.blocking ? `${launch.blocking} lucruri de rezolvat înainte de publicare` : "Pune linkul de bilete când platforma confirmă", tag: "lansare", tagTone: "warn" });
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
            <h1>Tablou</h1>
            <p>
              {lastUpdate ? `Actualizat ${dayMonth(lastUpdate)} la ${lastUpdate.slice(11, 16)}, din ${Object.keys(lastRep).length} ${Object.keys(lastRep).length === 1 ? "sursă" : "surse"}.` : "Niciun raport încă."}
              {daysLeft > 0 ? ` Mai sunt ${daysLeft} ${daysLeft === 1 ? "zi" : "zile"} până la eveniment.` : daysLeft === 0 ? " Evenimentul e azi." : " Evenimentul a avut loc."}
            </p>
          </div>
        </div>
        <div className="toolbar">
          <div className="seg">
            {RANGES.map(([v, label]) => (
              <Link key={v} href={q({ zile: v === "30" ? undefined : v, p: undefined })} className={String(range) === v ? "on" : undefined}>{label}</Link>
            ))}
          </div>
          {plats.map((p) => (
            <span key={p.platformId} className="chip on"><i className="dot" style={{ background: colorOf(p.color) }} />{p.name}</span>
          ))}
          <span className="sp" />
          <a className="btn" href={`/evenimente/${id}/tablou/export`}>Export CSV</a>
          <Link className="btn" href={`/evenimente/${id}/rapoarte`}>Importă raport</Link>
        </div>

        <div className="kpis">
          <div className="kpi"><span>Încasat brut</span><b>{lei(totals.gross)}<small>{unit(cur)}</small></b><em className="up">{totals.gaps.length ? `fără ${foreign.map((c) => money(totals.by[c], c)).join(", ")}: lipsește cursul BNR` : foreign.length ? `din care ${foreign.map((c) => money(totals.by[c], c)).join(", ")}, la cursul BNR` : `${signed(lastDay)} în ultima zi`}</em><Spark values={cum(dayTotals)} color="#5FE0B5" /></div>
          <div className="kpi"><span>Bilete vândute</span><b>{lei(totals.tickets)}{capacity ? <small>/{lei(capacity)}</small> : null}</b><em className="up">{capacity ? `${num1((totals.tickets / capacity) * 100)}% din sală` : "fără capacitate"}</em><Spark values={cum(dayTickets)} color="#5FE0B5" /></div>
          {taxesKnown ? (
            <div className="kpi"><span>Taxe datorate</span><b>{lei(rep.dueTotal)}<small>lei</small></b><em>{rep.totals.gross ? `${num1((rep.dueTotal / rep.totals.gross) * 100)}% din brut` : ""}</em></div>
          ) : (
            <Link className="kpi" href={`/evenimente/${id}/declaratii`}><span>Taxe datorate</span><b>{rep.dueTotal ? lei(rep.dueTotal) : "—"}{rep.dueTotal ? <small>lei, parțial</small> : null}</b><em>{rep.gaps ? `${rep.gaps} declarații în pregătire` : "toate declarațiile calculate"}</em></Link>
          )}
          <div className="kpi"><span>Net estimat</span><b>{net == null ? "—" : lei(net)}{net == null ? null : <small>{unit(cur)}</small>}</b><em>{net == null ? "după ce sunt gata toate declarațiile" : "după taxe și comisioane"}</em></div>
          {dec.toRecover > 0 ? (
            <Link className="kpi hot" href={`/evenimente/${id}/decont`}><span>De recuperat</span><b>{lei(dec.toRecover)}<small>{unit(cur)}</small></b><em className="dn">{currenciesOf(dec.toRecoverBy).some((c) => c !== cur) ? `${moneyList(dec.toRecoverBy)}, ` : ""}{dec.platforms.filter((p) => p.status === "diferenta").map((p) => p.name).join(", ")}, comision greșit</em></Link>
          ) : (
            <Link className="kpi" href={`/evenimente/${id}/decont`}><span>De recuperat</span><b>0<small>{unit(cur)}</small></b><em>{dec.waiting ? `${dec.waiting} viramente așteptate` : "deconturi corecte"}</em></Link>
          )}
        </div>


        {sp.eroare ? <p className="tag bad" style={{ marginBottom: 12 }}>{sp.eroare}</p> : null}
        <div className="g2" id="ritm">
          <div className="panel">
            <div className="ph2">
              <h3>Ritm față de țintă</h3>
              <div className="r">
                <div className="seg">
                  {cmpList.map((c) => <Link key={c.e.id} scroll={false} href={q({ vs: c.e.id })} className={cmp?.id === c.e.id ? "on" : undefined}>vs {c.e.name.length > 22 ? `${c.e.name.slice(0, 21)}…` : c.e.name}</Link>)}
                  {cmpList.length ? <Link scroll={false} href={q({ vs: "niciuna" })} className={!cmp ? "on" : undefined}>fără</Link> : null}
                </div>
              </div>
            </div>
            <div className="pace-k">
              <div><span>Ritm 7 zile</span><b>{lei(Math.round(pc.rate7))}<small> bilete/zi</small></b>{wk != null ? <em className={wk >= 0 ? "up" : "dn"}>{signed(Math.round(wk))}% vs săpt. trecută</em> : null}</div>
              <div><span>Necesar pentru țintă</span><b>{pc.rateNeeded == null ? "—" : lei(Math.ceil(pc.rateNeeded))}<small>{pc.rateNeeded == null ? "" : " bilete/zi"}</small></b><em className={onTrack ? "up" : "dn"}>{pc.rateNeeded == null ? (pc.daysLeft ? "țintă atinsă" : "vânzare încheiată") : onTrack ? "pe drumul bun" : "sub ritm"}</em></div>
              <div title={pc.method === "pickup" ? `După forma vânzărilor la: ${pc.basis.join(", ")}` : "La ritmul ultimei săptămâni"}><span>Prognoză la eveniment</span><b>{lei(Math.round(pc.projected))}<small>{pc.target ? ` / ${lei(pc.target)}` : ""}</small></b><em>{Math.round(pc.high) > Math.round(pc.low) ? `între ${lei(Math.round(pc.low))} și ${lei(Math.round(pc.high))} · ` : ""}{pc.soldOutChance != null ? `sold-out: ${Math.round(pc.soldOutChance * 100)}% din scenarii` : pc.target ? `${Math.round((pc.projected / pc.target) * 100)}% din țintă` : ""}</em></div>
              <div><span>Preț mediu</span><b>{lei2(pc.avgPrice)}<small> {unit(cur)}</small></b><em>{pc.targetLei ? `${Math.round((pc.gross / pc.targetLei) * 100)}% din ținta de ${money(pc.targetLei, cur)}` : `${money(pc.gross, cur)} încasat`}</em></div>
            </div>
            {pc.points.length ? (
              <svg className="pace" viewBox={`0 0 ${RW} ${RH}`} preserveAspectRatio="none" role="img" aria-label={`Bilete cumulate: ${pc.sold}, prognoză ${Math.round(pc.projected)}, țintă ${pc.target}`}>
                {[0.25, 0.5, 0.75].map((g) => <line key={g} x1={PAD} x2={RW - PAD} y1={Y(yMax * g)} y2={Y(yMax * g)} stroke="#2E2735" />)}
                {capacity && capacity !== pc.target ? <><line x1={PAD} x2={RW - PAD} y1={Y(capacity)} y2={Y(capacity)} stroke="#635A6C" strokeDasharray="2 4" /><text x={RW - PAD} y={Y(capacity) - 5} textAnchor="end" fill="#635A6C" fontSize="11">capacitate {lei(capacity)}</text></> : null}
                {pc.target ? <><line x1={PAD} x2={RW - PAD} y1={Y(pc.target)} y2={Y(pc.target)} stroke="var(--amb)" strokeDasharray="6 5" /><text x={RW - PAD} y={Y(pc.target) + 14} textAnchor="end" fill="var(--amb)" fontSize="11">țintă {lei(pc.target)}</text></> : null}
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
                <text x={RW - PAD} y={RH - 3} textAnchor="end" fill="#635A6C" fontSize="11">{dayMonth(eventDay)} · eveniment</text>
              </svg>
            ) : <p className="sub" style={{ padding: "40px 0" }}>Curba apare după primul raport confirmat.</p>}
            <div className="leg">
              <span><i className="dot" style={{ background: "var(--accent)" }} />vândut</span>
              {fcPath ? <span><i className="dot proj" />{pc.method === "pickup" ? `prognoză după forma vânzărilor la ${pc.basis.length} evenimente încheiate` : "prognoză la ritmul ultimei săptămâni"}</span> : null}
              {cmp && cmpCurve.length > 1 ? <span><i className="dot" style={{ background: "#8A8194" }} />{cmp.name}, aliniat pe zile până la eveniment</span> : null}
              {moments.length ? <span><i className="dot" style={{ background: "var(--pink)" }} />momente de marketing</span> : null}
            </div>
            <details className="pace-edit">
              <summary>Ținta și momentele de marketing</summary>
              <div className="pace-forms">
                <form action={targetAction.bind(null, id)}>
                  <label>Țintă bilete<input name="bilete" inputMode="numeric" defaultValue={metaOf(event).tinta?.bilete ?? ""} placeholder={capacity ? String(capacity) : "ex. 5000"} /></label>
                  <label>Țintă încasări ({unit(cur)})<input name="lei" inputMode="numeric" defaultValue={metaOf(event).tinta?.lei ?? ""} placeholder="opțional" /></label>
                  <button className="btn">Salvează ținta</button>
                </form>
                <form action={momentAction.bind(null, id)}>
                  <label>Data<input type="date" name="data" defaultValue={now} /></label>
                  <label>Ce s-a întâmplat<input name="eticheta" placeholder="Anunț headliner, campanie Meta, tier 2…" maxLength={60} /></label>
                  <button className="btn">Adaugă momentul</button>
                </form>
              </div>
              {moments.length ? (
                <ul className="moments">
                  {moments.map((mo, i) => (
                    <li key={i}><span>{dayMonth(mo.data)}</span>{mo.eticheta}<form action={removeMomentAction.bind(null, id, i)}><button className="x" aria-label={`Șterge ${mo.eticheta}`}>×</button></form></li>
                  ))}
                </ul>
              ) : null}
            </details>
          </div>
          <div className="panel">
            <div className="ph2"><h3>Ce se vede în cifre</h3><div className="r"><span className="tag">{obs.length}</span></div></div>
            <ul className="obs">
              {obs.slice(0, 5).map((o, i) => <li key={i}><i style={{ background: TONE[o.tone] }} />{o.text}</li>)}
            </ul>
            {obs.length > 5 ? (
              <details className="obs-more"><summary>încă {obs.length - 5}</summary><ul className="obs">{obs.slice(5).map((o, i) => <li key={i}><i style={{ background: TONE[o.tone] }} />{o.text}</li>)}</ul></details>
            ) : null}
          </div>
        </div>

        <div className="g2">
          <div className="panel">
            <div className="ph2">
              <h3>Vânzări pe zile</h3>
              <div className="r"><div className="seg"><Link href={q({ unit: undefined })} scroll={false} className={unitSel === "gross" ? "on" : undefined}>{cur === "RON" ? "Lei" : cur}</Link><Link href={q({ unit: "bilete" })} scroll={false} className={unitSel === "tickets" ? "on" : undefined}>Bilete</Link></div></div>
            </div>
            {n ? (
              <svg id="bars" viewBox="0 0 900 230" preserveAspectRatio="none" role="img" aria-label="Vânzări zilnice pe platforme">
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
            ) : <p className="sub" style={{ padding: "40px 0" }}>Niciun raport cu vânzări pe zile în perioada aleasă.</p>}
            <div className="leg">
              {series.series.map((x) => <span key={x.pid}><i className="dot" style={{ background: pcolor(x.pid) }} />{pname(x.pid)}</span>)}
              {n > 1 ? <span style={{ marginLeft: "auto" }}>Vârful: {dayMonth(series.days[peakIdx])}, {unitSel === "gross" ? money(peakVal, cur) : `${lei(peakVal)} bilete`}</span> : null}
            </div>
          </div>
          <div className="panel hall">
            {venue ? (
              <>
                <div className="ph2"><h3>{venue.name}</h3><div className="r"><span className="tag">{lei(free)} libere</span></div></div>
                <svg id="seats" viewBox={viewBox} role="img" aria-label={`Harta sălii ${venue.name}: ${totals.tickets} din ${capacity} locuri vândute`}>
                  {seats.map((p, i) => <circle key={i} cx={p.x.toFixed(1)} cy={p.y.toFixed(1)} r="2.4" style={{ fill: owner[i] ? pcolor(owner[i]!) : "#2E2735" }} />)}
                </svg>
                <div className="stage">SCENA</div>
              </>
            ) : (
              <>
                <div className="ph2"><h3>Bilete</h3><div className="r"><span className="tag">{lei(free)} libere</span></div></div>
                {capacity ? (
                  <>
                    <div className="fill-head">
                      <b>{Math.round((totals.tickets / capacity) * 100)}<small>%</small></b>
                      <span>
                        {lei(totals.tickets)} din {lei(capacity)} de bilete, fără loc numerotat.
                        {upcoming && last7 > 0
                          ? soldOutIn !== null && soldOutIn <= daysLeft
                            ? ` La ritmul din ultima săptămână (${lei(Math.round(last7))} pe zi) se vând toate în ${soldOutIn} ${soldOutIn === 1 ? "zi" : "zile"}.`
                            : ` La ritmul din ultima săptămână (${lei(Math.round(last7))} pe zi) ajungi la ${Math.round((projected / capacity) * 100)}% până la eveniment.`
                          : null}
                      </span>
                    </div>
                    <div className="waffle" role="img" aria-label={`${totals.tickets} din ${capacity} bilete vândute`}>
                      {cells.map((c, i) => <i key={i} className={c === "proj" ? "proj" : undefined} style={c && c !== "proj" ? { background: pcolor(c) } : undefined} />)}
                    </div>
                    <div className="leg">
                      <span>un pătrățel = {lei(Math.round(per))} bilete</span>
                      {upcoming && projected > totals.tickets ? <span><i className="dot proj" />estimat până la eveniment</span> : null}
                    </div>
                  </>
                ) : <p className="sub">Adaugă capacitatea ca să vezi cât s-a vândut din ea.</p>}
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
            <div className="ph2"><h3>Platforme</h3></div>
            <div className="scroll">
              <table className="dt">
                <thead><tr><th>Platformă</th><th className="l">Sursă</th><th>Bilete</th><th className="s">Brut</th><th>Comision</th><th>Net</th><th>Pondere</th><th className="l">Stare</th></tr></thead>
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
                        <td className="l">{lr ? KIND[lr.source_kind] ?? lr.source_kind : "—"}{lr ? <span className="sub2">{dayMonth(lr.received_at)}</span> : null}</td>
                        <td>{lei(p.tickets)}</td>
                        <td>{lei(p.gross)}{other.length ? <span className="sub2">{other.map((c) => money(p.by[c], c)).join(" + ")}</span> : null}</td>
                        <td style={bad ? { color: "var(--bad)" } : undefined}>{p.gross ? num1((p.commission / p.gross) * 100) : 0}%</td>
                        <td>{lei(p.gross - p.commission)}</td>
                        <td><span className="mini"><i style={{ width: `${share}%` }} /></span>{share}%</td>
                        <td className="l">
                          {bad ? <span className="tag bad">{signed(d!.diff)} {unit(d!.currency)}</span>
                            : review ? <span className="tag warn">{review} de verificat</span>
                            : lr?.source_kind === "link" ? <span className="tag ok">sincronizat</span>
                            : <span className="tag ok">corect</span>}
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
            <div className="ph2"><h3>De rezolvat</h3><div className="r"><span className="tag">{todos.length}</span></div></div>
            <div className="todo">
              {todos.length ? todos.map((t, i) => (
                <Link key={i} href={t.href}><span className={`ic ${t.tone}`}>{t.ic}</span><div><b>{t.title}</b><span>{t.sub}</span></div><span className={`tag ${t.tagTone}`}>{t.tag}</span></Link>
              )) : <p className="sub">Nimic de rezolvat.</p>}
            </div>
          </div>
        </div>


        <PeriodCompare cur={pcCur} prev={pcPrev} kind={perKind} next={pcNext} href={(o) => `${q(o)}#perioade`} hidden={Object.fromEntries(Object.entries({ zile: sp.zile, unit: sp.unit, vs: sp.vs }).filter(([, v]) => v)) as Record<string, string>} />

        <div className="g3b">
          <div className="panel">
            <div className="ph2"><h3>Categorii: când se termină</h3></div>
            <table className="dt">
              <thead><tr><th className="l">Categorie</th><th>Vândut</th><th>Ritm/zi</th><th className="l">Sold-out</th></tr></thead>
              <tbody>
                {catF.map((c) => (
                  <tr key={c.name}>
                    <td className="l">{c.name}<span className="sub2">{money(c.price, cur)}</span></td>
                    <td><span className="mini"><i style={{ width: `${Math.min(100, Math.round(c.pct))}%` }} /></span>{Math.round(c.pct)}%</td>
                    <td>{num1(c.rate)}</td>
                    <td className="l">{c.sold >= c.capacity && c.capacity ? <span className="tag ok">sold-out</span> : c.soldOutOn ? <span className="tag warn">~{dayMonth(c.soldOutOn)}</span> : <span className="sub2">nu înainte de eveniment</span>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="panel">
            <div className="ph2"><h3>Ziua săptămânii</h3></div>
            <div className="wd">
              {wd.map((d) => <div key={d.day}><i style={{ height: `${Math.max(3, (d.t / wdMax) * 100)}%`, background: d.t === wdMax ? "var(--pink)" : undefined }} /><span>{d.day.slice(0, 2)}</span><b>{lei(d.t)}</b></div>)}
            </div>
          </div>
          <div className="panel">
            <div className="ph2"><h3>Canale, ultimele 7 zile</h3></div>
            <div className="ptr">
              {pTrend.map((p) => (
                <div key={p.pid}>
                  <span><i className="dot" style={{ background: colorOf(p.color) }} />{p.name}</span>
                  <b>{lei(p.week)}</b>
                  <em className={p.growth == null ? "" : p.growth >= 0 ? "up" : "dn"}>{p.growth == null ? "nou" : `${signed(Math.round(p.growth))}%`}</em>
                  <i className="bar" style={{ ["--p" as string]: `${Math.round(p.share)}%`, ["--c" as string]: colorOf(p.color) }} />
                </div>
              ))}
              {!pTrend.length ? <p className="sub">Fără vânzări în ultima săptămână.</p> : null}
            </div>
          </div>
        </div>
        <div className="panel share" id="partajare">
          <div className="ph2"><h3>Trimite raportul</h3><div className="r"><span className="sub">fără cont, actualizat live; fiecare vede doar ce îi dai voie</span></div></div>
          <div className="share-grid">
            {SHARE_SCOPES.map((sc) => {
              const href = `/raport/${id}/${sc}/${shareToken(id, sc, metaOf(event).share_v ?? 1)}`;
              const who = { bilete: ["Artiști, agenți, manageri", "bilete, ritm, categorii; fără bani"], vanzari: ["Sponsori, sală, parteneri", "plus încasări și canale"], complet: ["Co-promotori, investitori", "plus bani: cont, platforme, taxe"] }[sc];
              return <a key={sc} className="share-c" href={href} target="_blank" rel="noreferrer"><b>{who[0]}</b><span>{who[1]}</span><code>{href.slice(0, 34)}…</code></a>;
            })}
          </div>
          <div className="share-mail">
            <form action={weeklyReportAction.bind(null, id)}>
              <input name="email" type="email" placeholder="email@partener.ro" required aria-label="Email" />
              <select name="scope" aria-label="Ce vede">{SHARE_SCOPES.map((sc) => <option key={sc} value={sc}>{sc === "bilete" ? "doar bilete" : sc === "vanzari" ? "vânzări" : "complet"}</option>)}</select>
              <select name="freq" aria-label="Cât de des"><option value="luni">în fiecare luni</option><option value="zilnic">zilnic</option></select>
              <button className="btn">Programează</button>
            </form>
            <form action={revokeShareAction.bind(null, id)} className="rev"><button className="btn ghost sm">Revocă toate linkurile</button></form>
          </div>
          {(metaOf(event).share_emails ?? []).length ? (
            <table className="dt subs">
              <tbody>
                {(metaOf(event).share_emails ?? []).map((x) => (
                  <tr key={x.email}>
                    <td className="l">{x.email}</td>
                    <td className="l"><span className="tag">{x.scope === "bilete" ? "doar bilete" : x.scope === "vanzari" ? "vânzări" : "complet"}</span></td>
                    <td className="l sub2">{x.freq === "zilnic" ? "zilnic" : "lunea"}{x.last ? ` · ultimul pe ${dayMonth(x.last)}` : ""}</td>
                    <td><form action={sendNowAction.bind(null, id, x.email)}><button className="btn sm ghost">Trimite acum</button></form></td>
                    <td><form action={removeWeeklyAction.bind(null, id, x.email)}><button className="x" aria-label={`Oprește pentru ${x.email}`}>×</button></form></td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : null}
          {(() => {
            const m = getDb().prepare("SELECT subject, body, recipients, created_at FROM messages WHERE event_id = ? AND kind = 'raport_programat' ORDER BY id DESC LIMIT 1").get(id) as { subject: string; body: string; recipients: string; created_at: string } | undefined;
            return m ? (
              <details className="last-mail">
                <summary>Ultimul email trimis: <b>{m.subject}</b> <span className="sub2">{dayMonth(m.created_at)} · în demo nu pleacă nimic real</span></summary>
                <pre>{m.body}</pre>
              </details>
            ) : null;
          })()}
        </div>
        <div className="panel">
          <div className="ph2"><h3>Ultimele vânzări</h3></div>
          <div className="scroll">
            <table className="dt">
              <thead><tr><th className="l">Data</th><th className="l">Platformă</th><th className="l">Categorie</th><th>Bilete</th><th>Valoare</th><th>Comision</th><th className="l">Raport</th><th className="l">Stare</th></tr></thead>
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
                      <td className="l">{l.status !== "confirmat" ? <span className="tag warn">de verificat</span> : unsure ? <span className="tag warn">nesigur</span> : <span className="tag ok">confirmat</span>}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <div className="pager">
            <span>{lines.total ? `${(page - 1) * PAGE + 1}–${Math.min(lines.total, page * PAGE)} din ${lei(lines.total)} de rânduri` : "Niciun rând de vânzare încă"}</span>
            <Pager page={page} pages={pages} href={(p) => q({ p })} />
          </div>
        </div>
      </div>
    </>
  );
}
