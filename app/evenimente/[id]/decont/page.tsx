import Link from "next/link";
import "../../../styles/pages/decont.css";
import { Header } from "@/components/Header";
import { Gap } from "@/components/Provenance";
import { requireEvent, pill } from "@/server/events";
import { decont } from "@/server/calc/decont";
import { metaOf } from "@/server/calc/sales";
import { dateRo, dayMonth, lei, lei2, money, num1, signed } from "@/components/format";
import { convert, rateLabel } from "@/server/fx";
import { today } from "@/server/legal/rules";
import { currenciesOf, unit } from "@/money";
import { MailActions } from "./MailActions";

export const dynamic = "force-dynamic";

const pct = (a: number, b: number) => (b > 0 ? Math.max(0, Math.min(100, (a / b) * 100)) : 0);

export default async function Decont({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ f?: string }> }) {
  const { id } = await params;
  const { f } = await searchParams;
  const event = await requireEvent(id);
  const d = decont(event);
  const meta = metaOf(event);
  const color = (c: string | null) => c ?? event.accent;
  const filter = f === "diferente" || f === "asteptare" ? f : "toate";
  const rows = d.payouts.filter((p) => filter === "toate" || (filter === "diferente" ? (p.diff ?? 0) < -0.5 : p.received == null));
  const nextDue = (pid?: string) => d.payouts.filter((x) => (!pid || x.platformId === pid) && x.received == null && x.dueOn).map((x) => x.dueOn as string).sort()[0];

  // Cifrele mari sunt în moneda evenimentului: fiecare virament în altă monedă e adus la cursul BNR din ziua lui.
  const cur = d.currency;
  const inCur = (p: (typeof d.payouts)[number], v: number) => {
    if (p.currency === cur) return v;
    const c = convert(v, p.currency, cur, p.receivedOn ?? p.dueOn ?? today());
    return c.ok ? c.amount : 0;
  };
  const mixed = d.payouts.some((p) => p.currency !== cur);
  const withContract = d.payouts.filter((p) => p.contractPct != null);
  const gross = d.payouts.reduce((a, p) => a + inCur(p, p.gross), 0);
  const retainedAll = d.payouts.reduce((a, p) => a + inCur(p, p.retained), 0);
  const received = d.payouts.reduce((a, p) => a + inCur(p, p.received ?? 0), 0);
  const expectedAll = withContract.reduce((a, p) => a + inCur(p, p.expected ?? 0), 0);
  const pendingLei = d.payouts.filter((p) => p.received == null).reduce((a, p) => a + inCur(p, p.expected ?? p.gross - p.retained), 0);
  const u = unit(cur);
  const extra = d.toRecover;
  const due = nextDue();

  const bad = d.platforms.find((p) => p.status === "diferenta");
  const w = bad?.worst;
  const mail = bad && w && bad.contract
    ? {
        subject: `Diferență comision, ${event.name}, ${dateRo(event.starts_at)}`,
        body: [
          "Bună ziua,",
          `În raportul din ${w.reportReceived ? dayMonth(w.reportReceived) : "—"} pentru ${event.name} ați reținut un comision de ${money(w.retained, w.currency, true)}, adică ${num1((w.retained / Math.max(1, w.gross)) * 100)}% din încasări. ${bad.contract.ref ? `Conform ${bad.contract.ref}, comisionul` : "Comisionul din contract"} este de ${num1(bad.contract.procent)}%, adică ${money((w.gross * bad.contract.procent) / 100, w.currency, true)}.${w.rates.length ? ` (Vânzările din raport sunt convertite în ${w.currency} la ${w.rates.map(rateLabel).join(", ")}.)` : ""}`,
          `În total, pe toate viramentele de la ${bad.name}, diferența este de ${money(-bad.diff, bad.currency, true)}. Vă rugăm să o virați odată cu decontul final.`,
          `Mulțumim,\n${meta.organizer ?? "Organizatorul evenimentului"}`,
        ],
      }
    : null;

  return (
    <>
      <Header event={pill(event)} active="decont" />
      <div className="wrap pg-decont">
        <div className="ph"><div><h1>Decont</h1><p>Ce trebuia să primești de la fiecare platformă, după comisionul din contract, față de ce ai primit.</p></div></div>

        <section className="band">
          <div className={`c lead${extra > 0.5 ? " bad" : " good"}`}>
            <span>{extra > 0.5 ? "De recuperat" : "Diferențe"}</span>
            <b>{extra > 0.5 ? lei(Math.round(extra)) : "0"}<small>{u}</small></b>
            <em>{extra > 0.5 ? `${d.diffs === 1 ? "o platformă a" : `${d.diffs} platforme au`} reținut mai mult decât scrie în contract` : "toate viramentele primite bat cu contractele"}</em>
          </div>
          <div className="c">
            <span>Primit</span>
            <b>{lei(Math.round(received))}<small>{u}</small></b>
            <div className="meter"><i style={{ width: `${pct(received, expectedAll)}%` }} /></div>
            <em>din {money(Math.round(expectedAll), cur)}, după comisioane{mixed ? "; viramentele în valută la cursul BNR din ziua lor" : ""}</em>
          </div>
          <div className="c">
            <span>Urmează</span>
            <b>{lei(Math.round(pendingLei))}<small>{u}</small></b>
            <em>{d.payouts.filter((p) => p.received == null).length} viramente{due ? `, următorul pe ${dayMonth(due)}` : ""}</em>
          </div>
          <div className="c">
            <span>Comision reținut</span>
            <b>{lei(Math.round(retainedAll))}<small>{u}</small></b>
            <em>{gross ? `${num1((retainedAll / gross) * 100)}% din ${money(Math.round(gross), cur)} vânduți` : "nimic vândut încă"}</em>
          </div>
        </section>

        <div className="lay">
          <section className="panel">
            <div className="ph2"><h3>Platforme</h3></div>
            {d.platforms.length ? d.platforms.map((p) => (
              <div key={p.platformId} className="pl">
                <div className="n">
                  <i style={{ background: color(p.color) }} />
                  <div>
                    <b>{p.name}</b>
                    <span>{p.contract ? `contract ${num1(p.contract.procent)}% · reținut ${num1(p.retainedPct)}%` : "fără comision în contract"}{p.currency !== cur ? ` · în ${p.currency}` : ""}</span>
                  </div>
                </div>
                <div className="prog">
                  <div className="track"><i style={{ width: `${pct(p.received ?? 0, p.expected ?? p.gross)}%`, background: color(p.color) }} /></div>
                  <span><b>{p.received == null ? "0" : lei(Math.round(p.received))}</b> din {p.expected == null ? "—" : money(Math.round(p.expected), p.currency)}</span>
                </div>
                <div className="st">
                  {p.status === "diferenta" ? <><b className="neg">{signed(Math.round(p.diff))}</b><span>{unit(p.currency)} de recuperat</span></>
                    : p.status === "asteptat" ? <><b>{nextDue(p.platformId) ? dayMonth(nextDue(p.platformId)!) : "—"}</b><span>urmează viramentul</span></>
                    : p.status === "fara_contract" ? <><b>—</b><span>fără contract</span></>
                    : <><b className="pos">corect</b><span>{p.pending ? `${p.pending} ${p.pending === 1 ? "virament urmează" : "viramente urmează"}` : "tot primit"}</span></>}
                </div>
              </div>
            )) : <p className="sub">Niciun virament înregistrat pentru acest eveniment.</p>}
            {bad && w ? (
              <p className="proof">
                Raportul {w.file ?? `#${w.reportId}`} din {w.reportReceived ? dayMonth(w.reportReceived) : "—"} arată un comision reținut de <mark>{money(w.retained, w.currency, true)}</mark>.{" "}
                {bad.contract?.ref ? `${bad.contract.ref[0].toUpperCase()}${bad.contract.ref.slice(1)}` : "Contractul"} prevede <mark>{num1(bad.contract?.procent ?? 0)}%</mark> din valoarea brută:{" "}
                {num1(bad.contract?.procent ?? 0)}% × {money(w.gross, w.currency)} = {money((w.gross * (bad.contract?.procent ?? 0)) / 100, w.currency, true)}. Ai primit cu {money(-(w.diff ?? 0), w.currency, true)} mai puțin.{w.rates.length ? ` Vânzările din raport sunt în altă monedă, convertite la ${w.rates.map(rateLabel).join(", ")}.` : ""}
              </p>
            ) : null}
            {d.platforms.some((p) => p.status === "fara_contract") ? <div style={{ marginTop: 14 }}><Gap text="comisionul din contract nu e introdus pentru toate platformele; fără el nu putem verifica decontul" /></div> : null}
          </section>

          {mail && bad && w ? (
            <section className="mail">
              <div className="mh">
                <div><span>Către</span>{bad.contract?.email ? <b>{bad.contract.email}</b> : <b className="miss">adaugă emailul de decontare din contract</b>}</div>
                <div><span>Subiect</span><b>{mail.subject}</b></div>
              </div>
              <div className="mb">{mail.body.map((para, i) => <p key={i} style={{ whiteSpace: "pre-line" }}>{para}</p>)}</div>
              <div className="att">
                {w.reportId ? <a href={`/evenimente/${id}/decont/dovezi?raport=${w.reportId}`} download>{w.file ?? `raport-${w.reportId}`}</a> : null}
                <a href={`/evenimente/${id}/decont/dovezi?calcul=${bad.platformId}`} download>calculul diferenței.xlsx</a>
              </div>
              <MailActions to={bad.contract?.email} subject={mail.subject} body={mail.body.join("\n\n")} />
            </section>
          ) : (
            <section className="panel allgood">
              <div className="art" aria-hidden="true">
                <div className="doc d1"><i /><i /><i /><i /></div>
                <div className="doc d2"><i /><i /><i /><i /><i /></div>
                <div className="doc d3"><i /><i /><i /></div>
                <svg className="seal" viewBox="0 0 64 64"><circle cx="32" cy="32" r="30" /><path d="M19 33l9 9 18-19" /></svg>
              </div>
              <h3>Ura! Totul e în regulă.</h3>
              <p>Fiecare platformă a reținut exact cât scrie în contract. Nu ai nimic de reclamat.</p>
            </section>
          )}
        </div>

        <section className="panel" style={{ marginTop: 16 }}>
          <div className="ph2">
            <h3>Viramente</h3>
            <div className="r">
              <div className="seg">
                <Link href="?" scroll={false} className={filter === "toate" ? "on" : undefined}>Toate {d.payouts.length}</Link>
                <Link href="?f=diferente" scroll={false} className={filter === "diferente" ? "on" : undefined}>Diferențe {d.payouts.filter((p) => (p.diff ?? 0) < -0.5).length}</Link>
                <Link href="?f=asteptare" scroll={false} className={filter === "asteptare" ? "on" : undefined}>Urmează {d.payouts.filter((p) => p.received == null).length}</Link>
              </div>
            </div>
          </div>
          <div className="scroll">
            <table className="dt">
              <thead><tr><th className="l">Data</th><th className="l">Platformă</th><th className="l">Referință</th><th className="l">Perioadă</th><th>Brut</th><th>Comision</th><th>Așteptat</th><th>Primit</th><th>Diferență</th><th className="l">Potrivire</th></tr></thead>
              <tbody>
                {rows.map((p) => {
                  const pl = d.platforms.find((x) => x.platformId === p.platformId);
                  const neg = (p.diff ?? 0) < -0.5;
                  return (
                    <tr key={p.id}>
                      <td>{p.receivedOn ? dayMonth(p.receivedOn) : p.dueOn ? dayMonth(p.dueOn) : "—"}</td>
                      <td className="l"><i className="dot" style={{ background: color(pl?.color ?? null) }} />{pl?.name ?? p.platformId}</td>
                      <td className="l">{p.reference ?? "—"}</td>
                      <td className="l">{p.period ?? "—"}</td>
                      <td>{lei(p.gross)}{p.currency !== cur ? <span className="sub2" title={p.rates.map(rateLabel).join(", ") || undefined}>{p.currency}</span> : null}</td>
                      <td>{lei2(p.retained)}</td>
                      <td>{p.expected == null ? "—" : lei2(p.expected)}</td>
                      <td>{p.received == null ? "—" : lei2(p.received)}</td>
                      <td style={neg ? { color: "var(--bad)" } : undefined}>{p.diff == null ? "—" : p.diff === 0 ? "0" : signed(p.diff, lei2)}</td>
                      <td className="l">{p.received == null ? <span className="tag">urmează</span> : p.diff == null ? <span className="tag warn">fără contract</span> : neg ? <span className="tag bad">comision</span> : <span className="tag ok">potrivit</span>}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <div className="pager"><span>{rows.length} viramente{d.toRecover ? ` · în total ${currenciesOf(d.toRecoverBy).map((c) => `${signed(-d.toRecoverBy[c], lei2)} ${unit(c)}`).join(" și ")} de recuperat` : ""}</span></div>
        </section>
      </div>
    </>
  );
}
