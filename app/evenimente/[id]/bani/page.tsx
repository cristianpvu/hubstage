import Link from "next/link";
import "../../../styles/pages/bani.css";
import { Header } from "@/components/Header";
import { requireEvent, pill } from "@/server/events";
import { cash, plansOf } from "@/server/calc/bani";
import { pace } from "@/server/calc/insights";
import { metaOf } from "@/server/calc/sales";
import { today } from "@/server/legal/rules";
import { dayMonth, lei, money } from "@/components/format";
import { payoutTermsAction, reserveAction } from "./actions";
import { plural, t } from "@/i18n";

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
    { k: t("În contul tău", "In your account"), v: c.inBank, cls: "bank" },
    { k: t("La platforme, nevirați", "Held by platforms"), v: c.atPlatform, cls: "plat" },
    { k: t("La cumpărători (rate)", "Owed by buyers (instalments)"), v: c.outstanding, cls: "rate" },
    { k: t("Comisioane platforme", "Platform commissions"), v: c.commission, cls: "fee" },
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
            <h1>{t("Bani", "Cash")}</h1>
            <p>{t(`Câți bani ai acum din ${event.name}, unde sunt restul și când vin. Vânzarea nu înseamnă bani în cont.`, `How much money you have from ${event.name} right now, where the rest is and when it arrives. A sale isn't money in the bank.`)}</p>
            <a className="btn sm ghost" style={{ marginTop: 12 }} href={`/evenimente/${id}/bani/contabil`}>{t("Pachet pentru contabil (Excel)", "Accountant package (Excel)")}</a>
          </div>
          <div style={{ textAlign: "right" }}>
            <span className="sub">{t("În cont acum", "In the bank now")}</span>
            <div className="big" style={{ fontSize: 56 }}>{money(Math.round(c.inBank))}</div>
            <span className="sub">{t(`liber de cheltuit, după ce pui deoparte ${lei(Math.round(c.setAside))}`, `free to spend after setting aside ${lei(Math.round(c.setAside))}`)}: <b style={{ color: c.free >= 0 ? "var(--ok)" : "var(--bad)" }}>{c.taxGaps ? t("cel mult ", "at most ") : ""}{money(Math.round(c.free))}</b></span>
          </div>
        </div>
        {eroare ? <p className="tag bad" style={{ marginBottom: 12 }}>{eroare}</p> : null}

        <div className="panel">
          <div className="ph2"><h3>{t(`Unde sunt cei ${money(Math.round(c.sold))} vânduți`, `Where the ${money(Math.round(c.sold))} in sales is`)}</h3></div>
          <div className="where">
            {parts.map((p) => p.v > 0 ? <div key={p.k} className={p.cls} style={{ flexGrow: p.v / tot }} title={`${p.k}: ${money(Math.round(p.v))}`} /> : null)}
          </div>
          <div className="where-leg">
            {parts.map((p) => (
              <div key={p.k}><i className={p.cls} /><span>{p.k}</span><b>{money(Math.round(p.v))}</b><em>{Math.round((p.v / tot) * 100)}%</em></div>
            ))}
          </div>
          <div className="aside">
            <div><span>{t("În cont", "In the bank")}</span><b>{lei(Math.round(c.inBank))}</b></div>
            <div className="op">−</div>
            <div><span>{t("Taxe și drepturi încă neplătite", "Taxes and royalties still unpaid")}</span><b>{lei(Math.round(c.taxesDue))}{c.taxGaps ? "+" : ""}</b><Link href={`/evenimente/${id}/declaratii`} className="sub2">{c.taxGaps ? t(`încă ${c.taxGaps} în pregătire: suma poate crește`, `${c.taxGaps} still being prepared: the amount may rise`) : t("vezi declarațiile", "see tax returns")}</Link></div>
            <div className="op">−</div>
            <div><span>{t("Rezervă retururi", "Refund reserve")} ({m.rezerva_retur ?? 0}%)</span><b>{lei(Math.round(c.refundReserve))}</b></div>
            {c.costsDue + c.artistDue > 0 ? <><div className="op">−</div><div><span>{t("Costuri de plătit și artist", "Costs and artist still to pay")}</span><b>{lei(Math.round(c.costsDue + c.artistDue))}</b><Link href={`/evenimente/${id}/buget#costuri`} className="sub2">{t("din Buget", "from Budget")}</Link></div></> : null}
            <div className="op">=</div>
            <div className="res"><span>{t("Poți cheltui", "You can spend")}</span><b style={{ color: c.free >= 0 ? "var(--ok)" : "var(--bad)" }}>{lei(Math.round(c.free))}</b></div>
          </div>
          {c.free < 0 ? <p className="warnline">{t(`Ai în cont cu ${money(Math.round(-c.free))} mai puțin decât ai de plătit (taxe, furnizori, artist).`, `You have ${money(Math.round(-c.free))} less in the bank than you owe (taxes, suppliers, artist).`)}{c.atPlatform > 0 ? t(` Platformele îți datorează ${money(Math.round(c.atPlatform))}${c.atPlatform >= -c.free ? ", destul ca să acoperi diferența când vin" : ""}: cere un avans sau o plată intermediară dacă plățile vin înaintea lor.`, ` Platforms owe you ${money(Math.round(c.atPlatform))}${c.atPlatform >= -c.free ? ", enough to cover the gap once it arrives" : ""}: ask for an advance or an interim payout if your bills come first.`) : ""}</p> : null}
        </div>

        {pc.daysLeft > 0 && pc.sold ? (
          <div className="proj-strip">
            <div><span>{t("Vânzări estimate la eveniment", "Forecast sales at the event")}</span><b>{money(Math.round(projSold))}</b><em>{pc.method === "pickup" ? t(`după forma vânzărilor la ${pc.basis.length} evenimente încheiate`, `from the sales curve of ${pc.basis.length} past events`) : t("la ritmul ultimei săptămâni", "at last week's pace")}</em></div>
            <div><span>{t("Liber de cheltuit după decontul final", "Free to spend after final settlement")}</span><b style={{ color: projFree >= 0 ? "var(--ok)" : "var(--bad)" }}>{money(Math.round(projFree))}</b><em>{t("după ce vin banii de la platforme, minus comisioane, taxe, costuri și artist", "once platforms pay out, minus commissions, taxes, costs and the artist")}</em></div>
            {slow.length > 1 ? <div><span>{t("Cine îți ține banii cel mai mult", "Who holds your money longest")}</span><b>{slow[0].name}: {slow[0].holdDays} {t("zile", "days")}</b><em>{t(`față de ${slow[slow.length - 1].name}: ${slow[slow.length - 1].holdDays} zile · bun de pus pe masă la negocierea contractului`, `vs ${slow[slow.length - 1].name}: ${slow[slow.length - 1].holdDays} days · worth raising when you negotiate the contract`)}</em></div> : null}
          </div>
        ) : null}
        <div className="g1">
          <div className="panel">
            <div className="ph2"><h3>{t("Prognoza contului", "Account forecast")}</h3><div className="r"><span className="sub">{t("din biletele vândute până azi, săptămână cu săptămână, până la 45 de zile după eveniment", "from tickets sold so far, week by week, up to 45 days after the event")}</span></div></div>
            {flow.length ? (
              <svg className="flow" viewBox={`0 0 ${W} ${H + 24}`} preserveAspectRatio="none" role="img" aria-label={t("Intrări, ieșiri și soldul contului pe săptămâni", "Weekly money in, money out and account balance")}>
                <line x1={PAD} x2={W - PAD} y1={mid} y2={mid} stroke="#2E2735" />
                {eventWeek >= 0 ? <><line x1={X(eventWeek)} x2={X(eventWeek)} y1={8} y2={H} stroke="var(--accent)" strokeDasharray="3 4" /><text x={X(eventWeek) + 5} y={18} fill="var(--accent)" fontSize="11">{t("eveniment", "event")}</text></> : null}
                {flow.map((f, i) => (
                  <g key={f.week}>
                    {f.inflow ? <rect x={X(i) - bw - 1} y={mid - (f.inflow / maxBar) * (H / 2 - 14)} width={bw} height={(f.inflow / maxBar) * (H / 2 - 14)} fill="var(--ok)" opacity=".75"><title>{`${dayMonth(f.week)}: +${money(Math.round(f.inflow))} · ${f.items.join(", ")}`}</title></rect> : null}
                    {f.outflow ? <rect x={X(i) + 1} y={mid} width={bw} height={(f.outflow / maxBar) * (H / 2 - 14)} fill="var(--bad)" opacity=".75"><title>{`${dayMonth(f.week)}: −${money(Math.round(f.outflow))} · ${f.items.join(", ")}`}</title></rect> : null}
                    {i % Math.max(1, Math.round(flow.length / 7)) === 0 ? <text x={X(i)} y={H + 18} textAnchor="middle" fill="#635A6C" fontSize="11">{dayMonth(f.week)}</text> : null}
                  </g>
                ))}
                <path d={balPath} fill="none" stroke="#E9E4EF" strokeWidth="2.2" />
                {flow.map((f, i) => <circle key={f.week} cx={X(i)} cy={B(f.balance)} r="2.6" fill={f.balance < 0 ? "var(--bad)" : "#E9E4EF"}><title>{`${dayMonth(f.week)}: ${t("sold", "balance")} ${money(Math.round(f.balance))}`}</title></circle>)}
              </svg>
            ) : null}
            <div className="leg">
              <span><i className="dot" style={{ background: "var(--ok)" }} />{t("intră (viramente, rate)", "in (payouts, instalments)")}</span>
              <span><i className="dot" style={{ background: "var(--bad)" }} />{t("iese (taxe la termen, furnizori, artist)", "out (taxes when due, suppliers, artist)")}</span>
              <span><i className="dot" style={{ background: "#E9E4EF" }} />{t("soldul contului", "account balance")}</span>
            </div>
            <p className={neg ? "warnline" : "sub"} style={{ marginTop: 10 }}>
              {neg
                ? t(`În săptămâna de ${dayMonth(neg.week)} contul ar coborî la ${money(Math.round(neg.balance))}: plățile la stat vin înaintea viramentelor. Cere un avans sau o plată intermediară de la platforme.`, `In the week of ${dayMonth(neg.week)} the account would drop to ${money(Math.round(neg.balance))}: tax payments fall due before the payouts arrive. Ask platforms for an advance or an interim payout.`)
                : c.minBalance ? t(`Cel mai jos punct: ${money(Math.round(c.minBalance.balance))}, în săptămâna de ${dayMonth(c.minBalance.week)}. Nu rămâi pe minus.`, `Lowest point: ${money(Math.round(c.minBalance.balance))}, in the week of ${dayMonth(c.minBalance.week)}. You never go negative.`) : ""}
            </p>
          </div>

        </div>
        {c.rates.byFinancer.organizator ? (
          <details className="panel rates-mini">
            <summary>
              <b>{t("Rate proprii", "Own instalment plans")}</b>
              <span>{t("de încasat", "to collect")} <em>{money(Math.round(c.rates.outstanding))}</em></span>
              {c.rates.overdue ? <span className="tag warn">{c.rates.overdue} {t("întârziate", "overdue")} · {money(Math.round(c.rates.overdueAmount))}</span> : null}
              {c.rates.toBlock ? <span className="tag">{t(`${c.rates.toBlock} bilete inactive la intrare până la ultima rată`, `${c.rates.toBlock} tickets blocked at the door until the last instalment`)}</span> : null}
              {c.rates.defaulted ? <span className="sub2">{t(`${c.rates.defaulted} anulate pentru neplată`, `${c.rates.defaulted} cancelled for non-payment`)}</span> : null}
              <span className="more">{t("detalii", "details")}</span>
            </summary>
            <p className="sub" style={{ margin: "8px 0" }}>
              {(() => { const n = Object.entries(c.rates.byFinancer).filter(([k]) => k !== "organizator").reduce((a, [, v]) => a + v.plans, 0); return t(
                `Ratele prin BNPL sau pe card (${n} planuri) sunt încasate integral: riscul e al finanțatorului. Aici sunt doar ratele plătite direct ție, lună de lună.`,
                `Instalments via BNPL or card (${n} plans) are paid to you in full: the lender carries the risk. Only instalments paid directly to you, month by month, are shown here.`); })()}
            </p>
            {late.length ? (
              <table className="dt">
                <thead><tr><th className="l">{t("Comanda", "Order")}</th><th className="l">{t("Scadentă", "Due")}</th><th>{t("Sumă", "Amount")}</th><th>{t("Întârziere", "Overdue by")}</th></tr></thead>
                <tbody>
                  {late.map((p) => {
                    const s = p.schedule.find((x) => !x.paid_on && x.due < now)!;
                    return <tr key={p.id}><td className="l">{p.order_ref}<span className="sub2">{p.category}</span></td><td className="l">{dayMonth(s.due)}</td><td>{money(Math.round(s.amount))}</td><td><span className="tag warn">{(() => { const n = Math.round((Date.parse(now) - Date.parse(s.due)) / 86400000); return `${n} ${plural(n, ["zi", "zile"], ["day", "days"])}`; })()}</span></td></tr>;
                  })}
                </tbody>
              </table>
            ) : null}
          </details>
        ) : null}
        <div className="panel" id="termeni">
          <div className="ph2"><h3>{t("Pe canale", "By channel")}</h3>{c.missingTerms.length ? <div className="r"><span className="tag warn">{t("termen de plată lipsă", "payout terms missing")}: {c.missingTerms.join(", ")}</span></div> : null}</div>
          <div className="scroll">
            <table className="dt">
              <thead><tr><th className="l">{t("Canal", "Channel")}</th><th>{t("Vândut", "Sold")}</th><th>{t("La cumpărători", "Owed by buyers")}</th><th>{t("Comision", "Commission")}</th><th>{t("Ți se cuvine", "Owed to you")}</th><th>{t("Primit", "Received")}</th><th>{t("La platformă", "At platform")}</th><th>{t("Ține banii", "Holds money")}</th><th className="l">{t("Următorul virament", "Next payout")}</th><th className="l">{t("Termen de plată (din contract)", "Payout terms (from contract)")}</th></tr></thead>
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
                    <td>{ch.own ? t("0 zile", "0 days") : ch.holdDays == null ? "—" : `${ch.holdDays} ${t("zile", "days")}`}</td>
                    <td className="l">{ch.nextPayout ? ch.atPlatform > 0 && ch.nextPayout < now ? <span className="tag bad">{t(`întârziat din ${dayMonth(ch.nextPayout)}`, `late since ${dayMonth(ch.nextPayout)}`)}</span> : dayMonth(ch.nextPayout) : "—"}</td>
                    <td className="l">
                      {ch.own ? <span className="sub2">{ch.payoutRule}</span> : (
                        <form className="terms" action={payoutTermsAction.bind(null, id, ch.platformId)}>
                          <input name={t("zile", "days")} inputMode="numeric" defaultValue={m.contracts?.[ch.platformId]?.plata_zile ?? ""} placeholder={t("zile", "days")} aria-label={t("zile după eveniment", "days after the event")} />
                          <span>{t("zile după · avans", "days after · advance")}</span>
                          <input name="avans" inputMode="numeric" defaultValue={m.contracts?.[ch.platformId]?.avans ?? ""} placeholder={t("lei", "RON")} aria-label={t("avans primit", "advance received")} />
                          <button className="btn sm">{t("Salvează", "Save")}</button>
                        </form>
                      )}
                    </td>
                  </tr>
                ))}
                <tr>
                  <td className="l"><b>{t("Total", "Total")}</b></td><td><b>{lei(Math.round(c.sold))}</b></td><td>{lei(Math.round(c.outstanding))}</td><td>{lei(Math.round(c.commission))}</td>
                  <td>{lei(Math.round(c.collected - c.commission))}</td><td><b>{lei(Math.round(c.inBank))}</b></td><td><b>{lei(Math.round(c.atPlatform))}</b></td><td /><td /><td />
                </tr>
              </tbody>
            </table>
          </div>
          <form className="reserve" action={reserveAction.bind(null, id)}>
            <label>{t("Rezervă pentru retururi (anulare, amânare)", "Refund reserve (cancellation, postponement)")}<input name="rezerva" inputMode="decimal" defaultValue={m.rezerva_retur ?? ""} placeholder="0" />%</label>
            <button className="btn sm">{t("Salvează", "Save")}</button>
            <span className="sub">{t("Din ce ai încasat, ținem deoparte procentul ăsta, ca să poți returna banii dacă evenimentul se anulează.", "We set this share of what you've collected aside, so you can refund buyers if the event is cancelled.")}</span>
          </form>
        </div>
        <p className="sub" style={{ marginTop: 12 }}>
          {t("„În cont” = viramentele confirmate în Decont, avansurile din contract și vânzarea proprie. Taxele vin din Declarații (minus plățile făcute din Depuneri).", "“In the bank” = payouts confirmed in Settlement, contract advances and your direct sales. Taxes come from Taxes (minus payments made under Filings).")}
        </p>
      </div>
    </>
  );
}
