import Link from "next/link";
import "../../../styles/pages/tablou.css";
import { Header } from "@/components/Header";
import { requireEvent, pill } from "@/server/events";
import { computeDeclarations } from "@/server/calc/declaratii";
import { decont } from "@/server/calc/decont";
import { allPlatforms, categorySales, dailySeries, lastReportByPlatform, latestLines, reports } from "@/server/calc/sales";
import { daysBetween, dayMonth, lei, lei2, num1, signed } from "@/components/format";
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
  const unit = sp.unit === "bilete" ? "tickets" : "gross";
  const page = Math.max(1, Number(sp.p) || 1);

  const rep = computeDeclarations(id);
  const { totals } = rep;
  const dec = decont(event);
  const platforms = allPlatforms();
  const pcolor = (pid: string) => colorOf(platforms.find((p) => p.id === pid)?.color ?? null);
  const pname = (pid: string) => platforms.find((p) => p.id === pid)?.name ?? pid;
  const ord = (pid: string) => platforms.findIndex((p) => p.id === pid);
  const series = dailySeries(id, range);
  series.series.sort((a, b) => ord(a.pid) - ord(b.pid));
  const all = dailySeries(id, 0);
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
  const net = taxesKnown ? totals.gross - rep.dueTotal - totals.commission : null;

  // Vânzări pe zile, bare stivuite
  const W = 900, H = 210;
  const n = series.days.length;
  const stack = series.days.map((_, i) => series.series.map((s) => s[unit][i]));
  const peakVal = Math.max(1, ...stack.map((xs) => xs.reduce((a, b) => a + b, 0)));
  const peakIdx = stack.findIndex((xs) => xs.reduce((a, b) => a + b, 0) === peakVal);
  const bw = n ? (W / n) * 0.62 : 0;
  const ticksEvery = Math.max(1, Math.round(n / 5));

  // Sala: un punct pe loc (sau pe mai multe locuri la săli mari), colorat după platforma care l-a vândut
  const capacity = event.capacity ?? 0;
  const dots = Math.min(capacity, 4000);
  const perDot = dots ? capacity / dots : 1;
  const seats: [number, number][] = [];
  if (dots) {
    const rows = 40;
    const perRow = Array.from({ length: rows }, (_, r) => 70 + r * 1.2);
    const scale = dots / perRow.reduce((a, b) => a + b, 0);
    for (let r = 0; r < rows && seats.length < dots; r++) {
      const rad = 190 + r * 7.6, k = Math.max(2, Math.round(perRow[r] * scale));
      for (let j = 0; j < k && seats.length < dots; j++) {
        const a = Math.PI / 2 + (j / (k - 1) - 0.5) * 1.55;
        seats.push([400 + rad * Math.cos(a), 330 - (-160 + rad * Math.sin(a))]);
      }
    }
  }
  let s = 11;
  const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
  const order = seats.map((_, i) => [i, i / seats.length + rnd() * 0.9] as const).sort((a, b) => a[1] - b[1]).map((x) => x[0]);
  const owner = new Array<string | null>(seats.length).fill(null);
  let pos = 0;
  for (const p of rep.platforms) for (let j = 0; j < Math.round(p.tickets / perDot) && pos < order.length; j++) owner[order[pos++]] = p.platformId;
  const free = Math.max(0, capacity - totals.tickets);

  // De rezolvat
  type Todo = { href: string; ic: string; tone: "p" | "a" | "o"; title: string; sub: string; tag: string; tagTone: string };
  const todos: Todo[] = [];
  for (const p of dec.platforms.filter((x) => x.status === "diferenta")) {
    todos.push({ href: `/evenimente/${id}/decont`, ic: "!", tone: "p", title: `${p.name} a reținut ${lei(-p.diff)} lei în plus`, sub: "Mailul de reclamație e gata scris", tag: "decont", tagTone: "bad" });
  }
  for (const r of toReview) {
    todos.push({ href: `/evenimente/${id}/rapoarte?raport=${r.id}`, ic: String(r.unsure || "?"), tone: "a", title: `${pname(r.platform_id)}: raport de verificat`, sub: r.unsure ? `${r.unsure} rânduri cu câmpuri nesigure` : "Confirmă rândurile extrase", tag: "raport", tagTone: "warn" });
  }
  if (rep.gaps) {
    todos.push({ href: "/surse", ic: String(rep.gaps), tone: "a", title: `${rep.gaps} declarații fără regulă verificată`, sub: "Confirmă cotele pe citatul oficial, în Surse", tag: "declarații", tagTone: "warn" });
  }
  for (const p of dec.platforms.filter((x) => x.status === "fara_contract")) {
    todos.push({ href: `/evenimente/${id}/decont`, ic: "%", tone: "o", title: `${p.name}: lipsește comisionul din contract`, sub: "Fără el nu putem verifica decontul", tag: "contract", tagTone: "" });
  }

  const q = (o: Record<string, string | number | undefined>) => {
    const u = new URLSearchParams();
    const m = { zile: range === 30 ? undefined : range, unit: unit === "tickets" ? "bilete" : undefined, p: page > 1 ? page : undefined, ...o };
    for (const [k, v] of Object.entries(m)) if (v !== undefined && v !== "") u.set(k, String(v));
    const str = u.toString();
    return str ? `?${str}` : "?";
  };
  const pages = Math.max(1, Math.ceil(lines.total / PAGE));
  const pageLinks = [...new Set([1, page - 1, page, page + 1, pages])].filter((x) => x >= 1 && x <= pages).sort((a, b) => a - b);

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
          {rep.platforms.map((p) => (
            <span key={p.platformId} className="chip on"><i className="dot" style={{ background: colorOf(p.color) }} />{p.name}</span>
          ))}
          <span className="sp" />
          <Link className="btn" href={`/evenimente/${id}/rapoarte`}>Importă raport</Link>
        </div>

        <div className="kpis">
          <div className="kpi"><span>Încasat brut</span><b>{lei(totals.gross)}<small>lei</small></b><em className="up">{signed(lastDay)} în ultima zi</em><Spark values={cum(dayTotals)} color="#5FE0B5" /></div>
          <div className="kpi"><span>Bilete vândute</span><b>{lei(totals.tickets)}{capacity ? <small>/{lei(capacity)}</small> : null}</b><em className="up">{capacity ? `${num1((totals.tickets / capacity) * 100)}% din sală` : "fără capacitate"}</em><Spark values={cum(dayTickets)} color="#5FE0B5" /></div>
          {taxesKnown ? (
            <div className="kpi"><span>Taxe datorate</span><b>{lei(rep.dueTotal)}<small>lei</small></b><em>{totals.gross ? `${num1((rep.dueTotal / totals.gross) * 100)}% din brut` : ""}</em></div>
          ) : (
            <Link className="kpi" href={`/evenimente/${id}/declaratii`}><span>Taxe datorate</span><b>{rep.dueTotal ? lei(rep.dueTotal) : "—"}{rep.dueTotal ? <small>lei, parțial</small> : null}</b><em>{rep.gaps} declarații așteaptă reguli verificate</em></Link>
          )}
          <div className="kpi"><span>Net estimat</span><b>{net == null ? "—" : lei(net)}{net == null ? null : <small>lei</small>}</b><em>{net == null ? "după ce se verifică regulile" : "după taxe și comisioane"}</em></div>
          {dec.toRecover > 0 ? (
            <Link className="kpi hot" href={`/evenimente/${id}/decont`}><span>De recuperat</span><b>{lei(dec.toRecover)}<small>lei</small></b><em className="dn">{dec.platforms.filter((p) => p.status === "diferenta").map((p) => p.name).join(", ")}, comision greșit</em></Link>
          ) : (
            <Link className="kpi" href={`/evenimente/${id}/decont`}><span>De recuperat</span><b>0<small>lei</small></b><em>{dec.waiting ? `${dec.waiting} viramente așteptate` : "deconturi corecte"}</em></Link>
          )}
        </div>

        <div className="g2">
          <div className="panel">
            <div className="ph2">
              <h3>Vânzări pe zile</h3>
              <div className="r"><div className="seg"><Link href={q({ unit: undefined })} className={unit === "gross" ? "on" : undefined}>Lei</Link><Link href={q({ unit: "bilete" })} className={unit === "tickets" ? "on" : undefined}>Bilete</Link></div></div>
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
              {n > 1 ? <span style={{ marginLeft: "auto" }}>Vârful: {dayMonth(series.days[peakIdx])}, {unit === "gross" ? `${lei(peakVal)} lei` : `${lei(peakVal)} bilete`}</span> : null}
            </div>
          </div>
          <div className="panel hall">
            <div className="ph2"><h3>Sala, loc cu loc</h3><div className="r"><span className="tag">{lei(free)} libere</span></div></div>
            {dots ? (
              <svg id="seats" viewBox="0 0 800 330" role="img" aria-label={`Harta sălii: ${totals.tickets} din ${capacity} locuri vândute`}>
                {seats.map(([x, y], i) => <circle key={i} cx={x.toFixed(1)} cy={y.toFixed(1)} r="2.5" style={{ fill: owner[i] ? pcolor(owner[i]!) : "#2E2735" }} />)}
              </svg>
            ) : <p className="sub">Adaugă capacitatea sălii ca să vezi harta.</p>}
            <div className="stage">SCENA</div>
            {perDot > 1 ? <p className="sub" style={{ textAlign: "center", marginTop: 6, fontSize: 11.5 }}>un punct = {num1(perDot)} locuri</p> : null}
            {cats.length ? (
              <div className="cats">
                {cats.map((c) => (
                  <div key={c.name}><span>{c.name} · {lei(c.price)} lei</span><b>{lei(c.sold)}/{lei(c.capacity)}</b><i style={{ ["--p" as string]: `${Math.min(100, Math.round((c.sold / Math.max(1, c.capacity)) * 100))}%` }} /></div>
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
                  {rep.platforms.map((p) => {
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
                        <td>{lei(p.gross)}</td>
                        <td style={bad ? { color: "var(--bad)" } : undefined}>{p.gross ? num1((p.commission / p.gross) * 100) : 0}%</td>
                        <td>{lei(p.gross - p.commission)}</td>
                        <td><span className="mini"><i style={{ width: `${share}%` }} /></span>{share}%</td>
                        <td className="l">
                          {bad ? <span className="tag bad">{signed(d!.diff)} lei</span>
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
                      <td className="l">{l.category ?? "—"}{l.unit_price ? ` · ${lei(l.unit_price)} lei` : ""}</td>
                      <td>{lei(l.tickets)}</td>
                      <td>{lei(l.gross)} lei</td>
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
            {pages > 1 ? (
              <div className="pg">
                <Link href={q({ p: Math.max(1, page - 1) })} aria-label="Pagina anterioară">‹</Link>
                {pageLinks.map((x) => <Link key={x} href={q({ p: x })} className={x === page ? "on" : undefined}>{x}</Link>)}
                <Link href={q({ p: Math.min(pages, page + 1) })} aria-label="Pagina următoare">›</Link>
              </div>
            ) : null}
          </div>
        </div>
      </div>
    </>
  );
}
