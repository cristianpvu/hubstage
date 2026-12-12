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

const colorOf = (c: string | null) => c ?? "var(--accent)";

export default async function Decont({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ f?: string }> }) {
  const { id } = await params;
  const { f } = await searchParams;
  const event = await requireEvent(id);
  const d = decont(event);
  const meta = metaOf(event);
  const filter = f === "diferente" || f === "asteptare" ? f : "toate";
  const max = Math.max(1, ...d.platforms.map((p) => p.expected ?? p.gross));
  const nextDue = (pid: string) => d.payouts.filter((x) => x.platformId === pid && x.received == null && x.dueOn).map((x) => x.dueOn as string).sort()[0];
  const bad = d.platforms.find((p) => p.status === "diferenta");
  const rows = d.payouts.filter((p) => filter === "toate" || (filter === "diferente" ? (p.diff ?? 0) < -0.5 : p.received == null));

  // Reclamația pentru platforma cu diferența cea mai mare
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

  return (
    <>
      <Header event={pill(event)} active="decont" />
      <div className="wrap pg-decont">
        <div className="ph">
          <div><h1>Decont</h1><p>Ce trebuia să primești, după comisionul din contract, comparat cu ce ai primit, pe fiecare platformă.</p></div>
          <div className="score">
            <div><b style={{ color: "var(--ok)" }}>{d.ok}</b><span>{d.ok === 1 ? "corectă" : "corecte"}</span></div>
            <div><b style={{ color: "var(--bad)" }}>{d.diffs}</b><span>{d.diffs === 1 ? "diferență" : "diferențe"}</span></div>
            <div><b>{d.waiting}</b><span>în așteptare</span></div>
          </div>
        </div>
        <div className="toolbar">
          <div className="seg">
            <Link href="?" className={filter === "toate" ? "on" : undefined}>Toate {d.payouts.length}</Link>
            <Link href="?f=diferente" className={filter === "diferente" ? "on" : undefined}>Diferențe {d.payouts.filter((p) => (p.diff ?? 0) < -0.5).length}</Link>
            <Link href="?f=asteptare" className={filter === "asteptare" ? "on" : undefined}>În așteptare {d.payouts.filter((p) => p.received == null).length}</Link>
          </div>
        </div>

        <div className="lay">
          <div className="panel">
            {d.platforms.length ? d.platforms.map((p) => {
              const recvPct = p.received != null ? (p.received / max) * 100 : 0;
              return (
                <div key={p.platformId} className={`pl${p.status === "diferenta" ? " bad" : ""}`}>
                  <div className="n">{p.name}<span>{p.contract ? (p.status === "diferenta" ? `contract ${num1(p.contract.procent)}%, reținut ${num1(p.retainedPct)}%` : `comision ${num1(p.contract.procent)}%`) : "fără comision din contract"}</span></div>
                  <div className="bars">
                    <div><span>Așteptat</span><i style={{ ["--w" as string]: `${((p.expected ?? 0) / max) * 100}%`, ["--c" as string]: colorOf(p.color) }} /><b>{p.expected == null ? "—" : lei2(p.expected)}</b></div>
                    <div><span>Primit</span><i style={{ ["--w" as string]: `${recvPct}%`, ["--c" as string]: p.status === "diferenta" ? "var(--bad)" : colorOf(p.color) }} /><b>{p.received == null ? "—" : lei2(p.received)}</b></div>
                  </div>
                  <div className="st">
                    {p.status === "diferenta" ? <><b>{signed(Math.round(p.diff))}</b><span className="sub">lei de recuperat</span></>
                      : p.status === "asteptat" ? <span className="tag">{nextDue(p.platformId) ? `așteptat ${dayMonth(nextDue(p.platformId)!)}` : "așteptat"}</span>
                      : p.status === "fara_contract" ? <span className="tag warn">fără contract</span>
                      : <span className="tag ok">corect{p.pending ? `, ${p.pending} așteptate` : ""}</span>}
                  </div>
                </div>
              );
            }) : <p className="sub">Niciun virament înregistrat pentru acest eveniment.</p>}
            {bad && w ? (
              <div className="proof">
                <h3>De unde știm</h3>
                <p>
                  Raportul {w.file ?? `#${w.reportId}`} din {w.reportReceived ? dayMonth(w.reportReceived) : "—"}: comision reținut <mark>{lei2(w.retained)} lei</mark><br />
                  {bad.contract?.ref ? `${bad.contract.ref[0].toUpperCase()}${bad.contract.ref.slice(1)}` : "Contractul"}: comision de <mark>{num1(bad.contract?.procent ?? 0)}%</mark> din valoarea brută<br />
                  {num1(bad.contract?.procent ?? 0)}% × {lei(w.gross)} = {lei2((w.gross * (bad.contract?.procent ?? 0)) / 100)} lei. Primit mai puțin: {lei2(-(w.diff ?? 0))} lei
                </p>
              </div>
            ) : null}
            {d.platforms.some((p) => p.status === "fara_contract") ? <div style={{ marginTop: 14 }}><Gap text="comisionul din contract nu e introdus pentru toate platformele; fără el nu putem verifica decontul" /></div> : null}
          </div>

          {mail && bad ? (
            <div className="mail">
              <div className="mh"><span>Către: <b>{bad.name}, persoana de contact din contract</b></span><span>Subiect: <b>{mail.subject}</b></span></div>
              <div className="mb">{mail.body.map((para, i) => <p key={i} style={{ whiteSpace: "pre-line" }}>{para}</p>)}</div>
              <div className="att">{w?.file ? <span>{w.file}</span> : null}{bad.contract?.ref ? <span>{bad.contract.ref}</span> : null}</div>
              <MailActions subject={mail.subject} body={mail.body.join("\n\n")} />
            </div>
          ) : (
            <div className="panel">
              <h3>Nicio reclamație de trimis</h3>
              <p className="s">Când o platformă reține mai mult decât scrie în contract, aici apare mailul de reclamație, gata scris, cu dovezile atașate.</p>
            </div>
          )}
        </div>

        <div className="panel" style={{ marginTop: 16 }}>
          <div className="ph2"><h3>Viramente</h3></div>
          <div className="scroll">
            <table className="dt">
              <thead><tr><th className="l">Data</th><th className="l">Platformă</th><th className="l">Referință</th><th className="l">Perioadă</th><th>Brut</th><th>Comision</th><th>Așteptat</th><th>Primit</th><th>Diferență</th><th className="l">Potrivire</th></tr></thead>
              <tbody>
                {rows.map((p) => {
                  const pl = d.platforms.find((x) => x.platformId === p.platformId);
                  const neg = (p.diff ?? 0) < -0.5;
                  return (
                    <tr key={p.id} className={neg ? "sel" : undefined}>
                      <td>{p.receivedOn ? dayMonth(p.receivedOn) : p.dueOn ? dayMonth(p.dueOn) : "—"}</td>
                      <td className="l"><i className="dot" style={{ background: colorOf(pl?.color ?? null) }} />{pl?.name ?? p.platformId}</td>
                      <td className="l">{p.reference ?? "—"}</td>
                      <td className="l">{p.period ?? "—"}</td>
                      <td>{lei(p.gross)}</td>
                      <td style={neg ? { color: "var(--bad)" } : undefined}>{lei2(p.retained)}</td>
                      <td>{p.expected == null ? "—" : lei2(p.expected)}</td>
                      <td>{p.received == null ? "—" : lei2(p.received)}</td>
                      <td style={neg ? { color: "var(--bad)" } : undefined}>{p.diff == null ? "—" : p.diff === 0 ? "0" : signed(p.diff, lei2)}</td>
                      <td className="l">{p.received == null ? <span className="tag">așteptat</span> : p.diff == null ? <span className="tag warn">fără contract</span> : neg ? <span className="tag bad">comision</span> : <span className="tag ok">potrivit</span>}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <div className="pager"><span>{rows.length} viramente{d.toRecover ? ` · în total ${signed(-d.toRecover, lei2)} lei de recuperat` : ""}</span></div>
        </div>
      </div>
    </>
  );
}
