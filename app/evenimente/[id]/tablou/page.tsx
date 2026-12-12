import Link from "next/link";
import "../../../styles/pages/tablou.css";
import { Header } from "@/components/Header";
import { Pager } from "@/components/Pager";
import { requireEvent, pill } from "@/server/events";
import { computeDeclarations } from "@/server/calc/declaratii";
import { decont } from "@/server/calc/decont";
import { allPlatforms, categorySales, dailySeries, eventCurrency, eventTotals, lastReportByPlatform, latestLines, platformSales, reports, reportState, soldByCategoryPlatform } from "@/server/calc/sales";
import { convert } from "@/server/fx";
import { BASE, currenciesOf, unit } from "@/money";
import { getVenue, seatsOf } from "@/server/venues";
import { daysBetween, dayMonth, lei, lei2, money, moneyList, num1, signed } from "@/components/format";
import { today } from "@/server/legal/rules";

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

export default async function Tablou({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ zile?: string; unit?: string; p?: string }> }) {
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

  const q = (o: Record<string, string | number | undefined>) => {
    const u = new URLSearchParams();
    const m = { zile: range === 30 ? undefined : range, unit: unitSel === "tickets" ? "bilete" : undefined, p: page > 1 ? page : undefined, ...o };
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
