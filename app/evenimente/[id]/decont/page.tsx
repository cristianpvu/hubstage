import Link from "next/link";
import "../../../styles/pages/decont.css";
import { Header } from "@/components/Header";
import { Gap } from "@/components/Provenance";
import { requireEvent, pill } from "@/server/events";
import { decont } from "@/server/calc/decont";
import { metaOf } from "@/server/calc/sales";
import { dateRo, dayMonth, lei, lei2, num1, signed } from "@/components/format";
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

  // Banii evenimentului: brutul vândut se împarte în ce ai primit, comisionul din contract, ce s-a reținut în plus și ce urmează.
  const withContract = d.payouts.filter((p) => p.contractPct != null);
  const gross = d.payouts.reduce((a, p) => a + p.gross, 0);
  const received = d.payouts.reduce((a, p) => a + (p.received ?? 0), 0);
  const expectedAll = withContract.reduce((a, p) => a + (p.expected ?? 0), 0);
  const expectedDone = withContract.filter((p) => p.received != null).reduce((a, p) => a + (p.expected ?? 0), 0);
  const pendingLei = d.payouts.filter((p) => p.received == null).reduce((a, p) => a + (p.expected ?? p.gross - p.retained), 0);
  const fair = withContract.reduce((a, p) => a + (p.gross * (p.contractPct ?? 0)) / 100, 0);
  const extra = d.toRecover;
  const parts = [
    { k: "Primit", v: received, c: "var(--ok)" },
    { k: "Comision din contract", v: fair, c: "rgba(255,255,255,.22)" },
    { k: "Reținut în plus", v: extra, c: "var(--bad)" },
    { k: "Urmează să primești", v: pendingLei, c: "hatch" },
  ].filter((x) => x.v > 0.5);
  const partsTotal = parts.reduce((a, x) => a + x.v, 0);
  const due = nextDue();

  const bad = d.platforms.find((p) => p.status === "diferenta");
  const w = bad?.worst;
  const mail = bad && w && bad.contract
    ? {
        subject: `Diferență comision, ${event.name}, ${dateRo(event.starts_at)}`,
        body: [
          "Bună ziua,",
          `În raportul din ${w.reportReceived ? dayMonth(w.reportReceived) : "—"} pentru ${event.name} ați reținut un comision de ${lei2(w.retained)} lei, adică ${num1((w.retained / Math.max(1, w.gross)) * 100)}% din încasări. ${bad.contract.ref ? `Conform ${bad.contract.ref}, comisionul` : "Comisionul din contract"} este de ${num1(bad.contract.procent)}%, adică ${lei2((w.gross * bad.contract.procent) / 100)} lei.`,
          `În total, pe toate viramentele de la ${bad.name}, diferența este de ${lei2(-bad.diff)} lei. Vă rugăm să o virați odată cu decontul final.`,
          `Mulțumim,\n${meta.organizer ?? "Organizatorul evenimentului"}`,
        ],
      }
    : null;

  // Scala graficului de comisioane: de la 0 până puțin peste cel mai mare procent
  const scale = Math.max(8, ...d.platforms.map((p) => Math.max(p.retainedPct, p.contract?.procent ?? 0))) * 1.15;

  return (
    <>
      <Header event={pill(event)} active="decont" />
      <div className="wrap pg-decont">
        <div className="ph"><div><h1>Decont</h1><p>Ce trebuia să primești de la fiecare platformă, după comisionul din contract, față de ce ai primit.</p></div></div>

        <section className="band">
          <div className={`c lead${extra > 0.5 ? " bad" : " good"}`}>
            <span>{extra > 0.5 ? "De recuperat" : "Diferențe"}</span>
            <b>{extra > 0.5 ? lei(Math.round(extra)) : "0"}<small>lei</small></b>
            <em>{extra > 0.5 ? `${d.diffs === 1 ? "o platformă a" : `${d.diffs} platforme au`} reținut mai mult decât scrie în contract` : "toate viramentele primite bat cu contractele"}</em>
          </div>
          <div className="c">
            <span>Primit</span>
            <b>{lei(Math.round(received))}<small>lei</small></b>
            <div className="meter"><i style={{ width: `${pct(received, expectedAll)}%` }} /></div>
            <em>din {lei(Math.round(expectedAll))} lei, după comisioane</em>
          </div>
          <div className="c">
            <span>Urmează</span>
            <b>{lei(Math.round(pendingLei))}<small>lei</small></b>
            <em>{d.payouts.filter((p) => p.received == null).length} viramente{due ? `, următorul pe ${dayMonth(due)}` : ""}</em>
          </div>
          <div className="c">
            <span>Comision reținut</span>
            <b>{lei(Math.round(d.platforms.reduce((a, p) => a + p.retained, 0)))}<small>lei</small></b>
            <em>{gross ? `${num1((d.platforms.reduce((a, p) => a + p.retained, 0) / gross) * 100)}% din ${lei(Math.round(gross))} lei vânduți` : "nimic vândut încă"}</em>
          </div>
        </section>

        {partsTotal > 0 ? (
          <section className="panel flow">
            <div className="ph2"><h3>Unde ajung banii</h3><div className="r"><span className="sub">{lei(Math.round(partsTotal))} lei vânduți prin platforme</span></div></div>
            <div className="split" role="img" aria-label={parts.map((x) => `${x.k}: ${lei(Math.round(x.v))} lei`).join(", ")}>
              {parts.map((x) => <i key={x.k} className={x.c === "hatch" ? "hatch" : undefined} style={{ width: `${(x.v / partsTotal) * 100}%`, background: x.c === "hatch" ? undefined : x.c }} />)}
            </div>
            <div className="legend">
              {parts.map((x) => (
                <div key={x.k}>
                  <i className={x.c === "hatch" ? "hatch" : undefined} style={{ background: x.c === "hatch" ? undefined : x.c }} />
                  <span>{x.k}</span>
                  <b>{lei(Math.round(x.v))} lei</b>
                  <em>{num1((x.v / partsTotal) * 100)}%</em>
                </div>
              ))}
            </div>
          </section>
        ) : null}

        <div className="lay">
          <section className="panel">
            <div className="ph2"><h3>Pe platforme</h3></div>
            {d.platforms.length ? d.platforms.map((p) => (
              <div key={p.platformId} className="pl">
                <div className="n">
                  <i style={{ background: color(p.color) }} />
                  <div>
                    <b>{p.name}</b>
                    <span>{p.contract ? `contract ${num1(p.contract.procent)}% · reținut ${num1(p.retainedPct)}%` : "fără comision în contract"}</span>
                  </div>
                </div>
                <div className="prog">
                  <div className="track"><i style={{ width: `${pct(p.received ?? 0, p.expected ?? p.gross)}%`, background: color(p.color) }} /></div>
                  <span><b>{p.received == null ? "0" : lei(Math.round(p.received))}</b> din {p.expected == null ? "—" : `${lei(Math.round(p.expected))} lei`}</span>
                </div>
                <div className="st">
                  {p.status === "diferenta" ? <><b className="neg">{signed(Math.round(p.diff))}</b><span>lei de recuperat</span></>
                    : p.status === "asteptat" ? <><b>{nextDue(p.platformId) ? dayMonth(nextDue(p.platformId)!) : "—"}</b><span>urmează viramentul</span></>
                    : p.status === "fara_contract" ? <><b>—</b><span>fără contract</span></>
                    : <><b className="pos">corect</b><span>{p.pending ? `${p.pending} ${p.pending === 1 ? "virament urmează" : "viramente urmează"}` : "tot primit"}</span></>}
                </div>
              </div>
            )) : <p className="sub">Niciun virament înregistrat pentru acest eveniment.</p>}
            {bad && w ? (
              <p className="proof">
                Raportul {w.file ?? `#${w.reportId}`} din {w.reportReceived ? dayMonth(w.reportReceived) : "—"} arată un comision reținut de <mark>{lei2(w.retained)} lei</mark>.{" "}
                {bad.contract?.ref ? `${bad.contract.ref[0].toUpperCase()}${bad.contract.ref.slice(1)}` : "Contractul"} prevede <mark>{num1(bad.contract?.procent ?? 0)}%</mark> din valoarea brută:{" "}
                {num1(bad.contract?.procent ?? 0)}% × {lei(w.gross)} = {lei2((w.gross * (bad.contract?.procent ?? 0)) / 100)} lei. Ai primit cu {lei2(-(w.diff ?? 0))} lei mai puțin.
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
            <section className="panel rates">
              <div className="ok-head">
                <svg viewBox="0 0 48 48" aria-hidden="true"><circle cx="24" cy="24" r="22" /><path d="M14 24.5l6.5 6.5L34 17.5" /></svg>
                <div><b>Comisioanele bat cu contractele</b><span>Fiecare platformă a reținut cât scrie în contract.</span></div>
              </div>
              <div className="scale">
                {d.platforms.filter((p) => p.contract).map((p) => (
                  <div key={p.platformId} className="rate">
                    <span>{p.name}</span>
                    <div className="axis">
                      <i className="ct" style={{ left: `${(p.contract!.procent / scale) * 100}%` }} />
                      <i className="rt" style={{ left: `${(p.retainedPct / scale) * 100}%`, background: color(p.color) }} />
                    </div>
                    <b>{num1(p.retainedPct)}%</b>
                  </div>
                ))}
              </div>
              <div className="key"><span><i className="rt" />reținut</span><span><i className="ct" />contract</span></div>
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
                      <td>{lei(p.gross)}</td>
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
          <div className="pager"><span>{rows.length} viramente{d.toRecover ? ` · în total ${signed(-d.toRecover, lei2)} lei de recuperat` : ""}</span></div>
        </section>
      </div>
    </>
  );
}
