import Link from "next/link";
import "../../../styles/pages/bani.css";
import { Header } from "@/components/Header";
import { requireEvent, pill } from "@/server/events";
import { cash, plansOf } from "@/server/calc/bani";
import { pace } from "@/server/calc/insights";
import { metaOf } from "@/server/calc/sales";
import { today } from "@/server/legal/rules";
import { dayMonth, lei } from "@/components/format";
import { payoutTermsAction, reserveAction } from "./actions";

export const dynamic = "force-dynamic";

// Bani: răspunsul la „câți bani am acum și câți pot cheltui”. Vânzarea ≠ bani în cont.

export default async function Bani({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ eroare?: string }> }) {
  const { id } = await params;
  const { eroare } = await searchParams;
  const event = await requireEvent(id);
  const now = today();
  const c = cash(event, now);
  // Unde ajungi: vânzările estimate la eveniment (aceeași prognoză ca în Tablou), trecute prin aceleași procente.
  const pc = pace(event, now);
  const ratio = pc.sold ? pc.projected / pc.sold : 1;
  const projSold = c.sold * ratio, projFree = c.free + c.atPlatform + c.outstanding + (projSold - c.sold) * (c.sold ? 1 - (c.commission + c.taxesDue) / c.sold : 0);
  const slow = [...c.channels].filter((x) => x.holdDays != null && !x.own).sort((a, b) => (b.holdDays ?? 0) - (a.holdDays ?? 0));
  const m = metaOf(event);
  const late = plansOf(id).filter((p) => p.financer === "organizator" && p.status === "in_curs" && p.schedule.some((s) => !s.paid_on && s.due < now)).slice(0, 8);

  // Bara „unde sunt banii”: vândut = în cont + la platforme + comisioane + încă la cumpărători
  const parts = [
    { k: "În contul tău", v: c.inBank, cls: "bank" },
    { k: "La platforme, nevirați", v: c.atPlatform, cls: "plat" },
    { k: "La cumpărători (rate)", v: c.outstanding, cls: "rate" },
    { k: "Comisioane platforme", v: c.commission, cls: "fee" },
  ];
  const tot = Math.max(1, parts.reduce((a, p) => a + p.v, 0));

  // Prognoza contului: bare intrări / ieșiri pe săptămâni + linia soldului
  const W = 900, H = 220, PAD = 30;
  const flow = c.flow;
  const maxBar = Math.max(1, ...flow.map((f) => Math.max(f.inflow, f.outflow)));
  const balMax = Math.max(1, ...flow.map((f) => Math.abs(f.balance)));
  const bw = flow.length ? ((W - PAD * 2) / flow.length) * 0.36 : 0;
  const X = (i: number) => PAD + ((i + 0.5) / Math.max(1, flow.length)) * (W - PAD * 2);
  const mid = H / 2 + 10;
  const B = (v: number) => mid - (v / balMax) * (H / 2 - 14);
  const balPath = flow.map((f, i) => `${i ? "L" : "M"}${X(i).toFixed(1)},${B(f.balance).toFixed(1)}`).join(" ");
  const eventWeek = flow.findIndex((f) => event.starts_at.slice(0, 10) < new Date(Date.parse(f.week) + 7 * 86400000).toISOString().slice(0, 10));
  const neg = c.minBalance && c.minBalance.balance < 0 ? c.minBalance : null;

  return (
    <>
      <Header event={pill(event)} active="bani" />
      <div className="wrap pg-bani">
        <div className="ph">
          <div>
            <h1>Bani</h1>
            <p>Câți bani ai acum din {event.name}, unde sunt restul și când vin. Vânzarea nu înseamnă bani în cont.</p>
            <a className="btn sm ghost" style={{ marginTop: 12 }} href={`/evenimente/${id}/bani/contabil`}>Pachet pentru contabil (Excel)</a>
          </div>
          <div style={{ textAlign: "right" }}>
            <span className="sub">În cont acum</span>
            <div className="big" style={{ fontSize: 56 }}>{lei(Math.round(c.inBank))} lei</div>
            <span className="sub">liber de cheltuit, după ce pui deoparte {lei(Math.round(c.setAside))}: <b style={{ color: c.free >= 0 ? "var(--ok)" : "var(--bad)" }}>{c.taxGaps ? "cel mult " : ""}{lei(Math.round(c.free))} lei</b></span>
          </div>
        </div>
        {eroare ? <p className="tag bad" style={{ marginBottom: 12 }}>{eroare}</p> : null}

        <div className="panel">
          <div className="ph2"><h3>Unde sunt cei {lei(Math.round(c.sold))} lei vânduți</h3></div>
          <div className="where">
            {parts.map((p) => p.v > 0 ? <div key={p.k} className={p.cls} style={{ flexGrow: p.v / tot }} title={`${p.k}: ${lei(Math.round(p.v))} lei`} /> : null)}
          </div>
          <div className="where-leg">
            {parts.map((p) => (
              <div key={p.k}><i className={p.cls} /><span>{p.k}</span><b>{lei(Math.round(p.v))} lei</b><em>{Math.round((p.v / tot) * 100)}%</em></div>
            ))}
          </div>
          <div className="aside">
            <div><span>În cont</span><b>{lei(Math.round(c.inBank))}</b></div>
            <div className="op">−</div>
            <div><span>Taxe și drepturi încă neplătite</span><b>{lei(Math.round(c.taxesDue))}{c.taxGaps ? "+" : ""}</b><Link href={`/evenimente/${id}/declaratii`} className="sub2">{c.taxGaps ? `încă ${c.taxGaps} în pregătire: suma poate crește` : "vezi declarațiile"}</Link></div>
            <div className="op">−</div>
            <div><span>Rezervă retururi ({m.rezerva_retur ?? 0}%)</span><b>{lei(Math.round(c.refundReserve))}</b></div>
            {c.costsDue + c.artistDue > 0 ? <><div className="op">−</div><div><span>Costuri de plătit și artist</span><b>{lei(Math.round(c.costsDue + c.artistDue))}</b><Link href={`/evenimente/${id}/buget#costuri`} className="sub2">din Buget</Link></div></> : null}
            <div className="op">=</div>
            <div className="res"><span>Poți cheltui</span><b style={{ color: c.free >= 0 ? "var(--ok)" : "var(--bad)" }}>{lei(Math.round(c.free))}</b></div>
          </div>
          {c.free < 0 ? <p className="warnline">Ai în cont cu {lei(Math.round(-c.free))} lei mai puțin decât ai de plătit (taxe, furnizori, artist).{c.atPlatform > 0 ? ` Platformele îți datorează ${lei(Math.round(c.atPlatform))} lei${c.atPlatform >= -c.free ? ", destul ca să acoperi diferența când vin" : ""}: cere un avans sau o plată intermediară dacă plățile vin înaintea lor.` : ""}</p> : null}
        </div>

        {pc.daysLeft > 0 && pc.sold ? (
          <div className="proj-strip">
            <div><span>Vânzări estimate la eveniment</span><b>{lei(Math.round(projSold))} lei</b><em>{pc.method === "pickup" ? `după forma vânzărilor la ${pc.basis.length} evenimente încheiate` : "la ritmul ultimei săptămâni"}</em></div>
            <div><span>Liber de cheltuit după decontul final</span><b style={{ color: projFree >= 0 ? "var(--ok)" : "var(--bad)" }}>{lei(Math.round(projFree))} lei</b><em>după ce vin banii de la platforme, minus comisioane, taxe, costuri și artist</em></div>
            {slow.length > 1 ? <div><span>Cine îți ține banii cel mai mult</span><b>{slow[0].name}: {slow[0].holdDays} zile</b><em>față de {slow[slow.length - 1].name}: {slow[slow.length - 1].holdDays} zile · bun de pus pe masă la negocierea contractului</em></div> : null}
          </div>
        ) : null}
        <div className="g1">
          <div className="panel">
            <div className="ph2"><h3>Prognoza contului</h3><div className="r"><span className="sub">din biletele vândute până azi, săptămână cu săptămână, până la 45 de zile după eveniment</span></div></div>
            {flow.length ? (
              <svg className="flow" viewBox={`0 0 ${W} ${H + 24}`} preserveAspectRatio="none" role="img" aria-label="Intrări, ieșiri și soldul contului pe săptămâni">
                <line x1={PAD} x2={W - PAD} y1={mid} y2={mid} stroke="#2E2735" />
                {eventWeek >= 0 ? <><line x1={X(eventWeek)} x2={X(eventWeek)} y1={8} y2={H} stroke="var(--accent)" strokeDasharray="3 4" /><text x={X(eventWeek) + 5} y={18} fill="var(--accent)" fontSize="11">eveniment</text></> : null}
                {flow.map((f, i) => (
                  <g key={f.week}>
                    {f.inflow ? <rect x={X(i) - bw - 1} y={mid - (f.inflow / maxBar) * (H / 2 - 14)} width={bw} height={(f.inflow / maxBar) * (H / 2 - 14)} fill="var(--ok)" opacity=".75"><title>{`${dayMonth(f.week)}: +${lei(Math.round(f.inflow))} lei · ${f.items.join(", ")}`}</title></rect> : null}
                    {f.outflow ? <rect x={X(i) + 1} y={mid} width={bw} height={(f.outflow / maxBar) * (H / 2 - 14)} fill="var(--bad)" opacity=".75"><title>{`${dayMonth(f.week)}: −${lei(Math.round(f.outflow))} lei · ${f.items.join(", ")}`}</title></rect> : null}
                    {i % Math.max(1, Math.round(flow.length / 7)) === 0 ? <text x={X(i)} y={H + 18} textAnchor="middle" fill="#635A6C" fontSize="11">{dayMonth(f.week)}</text> : null}
                  </g>
                ))}
                <path d={balPath} fill="none" stroke="#E9E4EF" strokeWidth="2.2" />
                {flow.map((f, i) => <circle key={f.week} cx={X(i)} cy={B(f.balance)} r="2.6" fill={f.balance < 0 ? "var(--bad)" : "#E9E4EF"}><title>{`${dayMonth(f.week)}: sold ${lei(Math.round(f.balance))} lei`}</title></circle>)}
              </svg>
            ) : null}
            <div className="leg">
              <span><i className="dot" style={{ background: "var(--ok)" }} />intră (viramente, rate)</span>
              <span><i className="dot" style={{ background: "var(--bad)" }} />iese (taxe la termen, furnizori, artist)</span>
              <span><i className="dot" style={{ background: "#E9E4EF" }} />soldul contului</span>
            </div>
            <p className={neg ? "warnline" : "sub"} style={{ marginTop: 10 }}>
              {neg
                ? `În săptămâna de ${dayMonth(neg.week)} contul ar coborî la ${lei(Math.round(neg.balance))} lei: plățile la stat vin înaintea viramentelor. Cere un avans sau o plată intermediară de la platforme.`
                : c.minBalance ? `Cel mai jos punct: ${lei(Math.round(c.minBalance.balance))} lei, în săptămâna de ${dayMonth(c.minBalance.week)}. Nu rămâi pe minus.` : ""}
            </p>
          </div>

        </div>
        {c.rates.byFinancer.organizator ? (
          <details className="panel rates-mini">
            <summary>
              <b>Rate proprii</b>
              <span>de încasat <em>{lei(Math.round(c.rates.outstanding))} lei</em></span>
              {c.rates.overdue ? <span className="tag warn">{c.rates.overdue} întârziate · {lei(Math.round(c.rates.overdueAmount))} lei</span> : null}
              {c.rates.toBlock ? <span className="tag">{c.rates.toBlock} bilete inactive la intrare până la ultima rată</span> : null}
              {c.rates.defaulted ? <span className="sub2">{c.rates.defaulted} anulate pentru neplată</span> : null}
              <span className="more">detalii</span>
            </summary>
            <p className="sub" style={{ margin: "8px 0" }}>
              Ratele prin BNPL sau pe card ({Object.entries(c.rates.byFinancer).filter(([k]) => k !== "organizator").reduce((a, [, v]) => a + v.plans, 0)} planuri) sunt încasate integral: riscul e al finanțatorului.
              Aici sunt doar ratele plătite direct ție, lună de lună.
            </p>
            {late.length ? (
              <table className="dt">
                <thead><tr><th className="l">Comanda</th><th className="l">Scadentă</th><th>Sumă</th><th>Întârziere</th></tr></thead>
                <tbody>
                  {late.map((p) => {
                    const s = p.schedule.find((x) => !x.paid_on && x.due < now)!;
                    return <tr key={p.id}><td className="l">{p.order_ref}<span className="sub2">{p.category}</span></td><td className="l">{dayMonth(s.due)}</td><td>{lei(Math.round(s.amount))} lei</td><td><span className="tag warn">{Math.round((Date.parse(now) - Date.parse(s.due)) / 86400000)} zile</span></td></tr>;
                  })}
                </tbody>
              </table>
            ) : null}
          </details>
        ) : null}
        <div className="panel" id="termeni">
          <div className="ph2"><h3>Pe canale</h3>{c.missingTerms.length ? <div className="r"><span className="tag warn">termen de plată lipsă: {c.missingTerms.join(", ")}</span></div> : null}</div>
          <div className="scroll">
            <table className="dt">
              <thead><tr><th className="l">Canal</th><th>Vândut</th><th>La cumpărători</th><th>Comision</th><th>Ți se cuvine</th><th>Primit</th><th>La platformă</th><th>Ține banii</th><th className="l">Următorul virament</th><th className="l">Termen de plată (din contract)</th></tr></thead>
              <tbody>
                {c.channels.map((ch) => (
                  <tr key={ch.platformId}>
                    <td className="l"><i className="dot" style={{ background: ch.color ?? "var(--accent)" }} />{ch.name}</td>
                    <td>{lei(Math.round(ch.gross))}</td>
                    <td>{ch.outstanding ? lei(Math.round(ch.outstanding)) : "—"}</td>
                    <td>{lei(Math.round(ch.commission))}</td>
                    <td>{lei(Math.round(ch.owed))}</td>
                    <td>{lei(Math.round(ch.received))}</td>
                    <td><b>{ch.own ? "—" : lei(Math.round(ch.atPlatform))}</b></td>
                    <td>{ch.own ? "0 zile" : ch.holdDays == null ? "—" : `${ch.holdDays} zile`}</td>
                    <td className="l">{ch.nextPayout ? ch.atPlatform > 0 && ch.nextPayout < now ? <span className="tag bad">întârziat din {dayMonth(ch.nextPayout)}</span> : dayMonth(ch.nextPayout) : "—"}</td>
                    <td className="l">
                      {ch.own ? <span className="sub2">{ch.payoutRule}</span> : (
                        <form className="terms" action={payoutTermsAction.bind(null, id, ch.platformId)}>
                          <input name="zile" inputMode="numeric" defaultValue={m.contracts?.[ch.platformId]?.plata_zile ?? ""} placeholder="zile" aria-label="zile după eveniment" />
                          <span>zile după · avans</span>
                          <input name="avans" inputMode="numeric" defaultValue={m.contracts?.[ch.platformId]?.avans ?? ""} placeholder="lei" aria-label="avans primit" />
                          <button className="btn sm">Salvează</button>
                        </form>
                      )}
                    </td>
                  </tr>
                ))}
                <tr>
                  <td className="l"><b>Total</b></td><td><b>{lei(Math.round(c.sold))}</b></td><td>{lei(Math.round(c.outstanding))}</td><td>{lei(Math.round(c.commission))}</td>
                  <td>{lei(Math.round(c.collected - c.commission))}</td><td><b>{lei(Math.round(c.inBank))}</b></td><td><b>{lei(Math.round(c.atPlatform))}</b></td><td /><td /><td />
                </tr>
              </tbody>
            </table>
          </div>
          <form className="reserve" action={reserveAction.bind(null, id)}>
            <label>Rezervă pentru retururi (anulare, amânare)<input name="rezerva" inputMode="decimal" defaultValue={m.rezerva_retur ?? ""} placeholder="0" />%</label>
            <button className="btn sm">Salvează</button>
            <span className="sub">Din ce ai încasat, ținem deoparte procentul ăsta, ca să poți returna banii dacă evenimentul se anulează.</span>
          </form>
        </div>
        <p className="sub" style={{ marginTop: 12 }}>
          „În cont” = viramentele confirmate în Decont, avansurile din contract și vânzarea proprie. Taxele vin din Declarații (minus plățile făcute din Depuneri).
        </p>
      </div>
    </>
  );
}
