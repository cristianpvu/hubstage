import Link from "next/link";
import "../styles/pages/platforme.css";
import { Header } from "@/components/Header";
import { requireUser } from "@/server/session";
import { platformScores } from "@/server/calc/platforme";
import { today } from "@/server/legal/rules";
import { lei, lei2 } from "@/components/format";

export const dynamic = "force-dynamic";

// Platformele de ticketing, comparate pe toate evenimentele: cine vinde, cine reține mai mult decât scrie în contract,
// cine ține banii și cine întârzie. Datele vin din rapoartele și viramentele deja intrate în HubStage.
export default async function Platforme() {
  await requireUser();
  const now = today();
  const { rows, best } = platformScores(now);
  const pct = (n: number | null) => (n == null ? "—" : `${lei2(Math.round(n * 10) / 10)}%`);
  const trend = (r: (typeof rows)[number]) => (r.prev30 ? Math.round(((r.last30 - r.prev30) / r.prev30) * 100) : null);

  return (
    <>
      <Header active="platforme" />
      <div className="wrap pg-plat">
        <div className="ph">
          <div>
            <h1>Platforme</h1>
            <p>Toate platformele pe care vinzi, comparate pe toate evenimentele: cât vinde fiecare, cât reține de fapt, cât îți ține banii și cât de des întârzie. Bun de pus pe masă la negocierea următorului contract.</p>
          </div>
        </div>

        <div className="kpis">
          <div className="kpi"><span>Ține banii cel mai puțin</span><b>{best.hold?.name ?? "—"}</b><em>{best.hold ? `${best.hold.holdDays} zile de la vânzare la virament` : "încă fără viramente"}</em></div>
          <div className="kpi"><span>Reține cel mai puțin</span><b>{best.cheapest?.name ?? "—"}</b><em>{best.cheapest ? `${pct(best.cheapest.retainedPct)} din încasări, în realitate` : "—"}</em></div>
          <div className="kpi"><span>Crește cel mai repede</span><b>{best.growing?.name ?? "—"}</b><em>{best.growing ? `${trend(best.growing)! >= 0 ? "+" : ""}${trend(best.growing)}% bilete în ultimele 30 de zile` : "prea puține date"}</em></div>
          {(() => { const o = rows.reduce((a, r) => a + r.overcharged, 0); return <div className={`kpi${o ? " hot" : ""}`}><span>Reținut peste contract</span><b>{lei(Math.round(o))}<small>lei</small></b><em>{o ? `${rows.filter((r) => r.overcharged).map((r) => r.name).join(", ")} · de cerut înapoi` : "toate platformele respectă contractul"}</em></div>; })()}
        </div>

        <div className="panel">
          <div className="ph2"><h3>Cine vinde biletele tale</h3><div className="r"><span className="sub">din încasări, pe toate evenimentele</span></div></div>
          <div className="share">
            {rows.map((r) => <i key={r.id} style={{ width: `${r.share * 100}%`, background: r.color ?? "var(--accent)" }} title={`${r.name}: ${Math.round(r.share * 100)}%`} />)}
          </div>
          <div className="share-l">
            {rows.map((r) => <span key={r.id}><i style={{ background: r.color ?? "var(--accent)" }} />{r.name} <b>{Math.round(r.share * 100)}%</b></span>)}
          </div>
        </div>

        <div className="panel">
          <div className="ph2"><h3>Fișa fiecărei platforme</h3><div className="r"><span className="sub">sumele în lei; vânzările în altă monedă la cursul BNR</span></div></div>
          <div className="scroll">
            <table className="dt">
              <thead><tr>
                <th className="l">Platformă</th><th>Evenimente</th><th>Bilete</th><th>Încasat</th><th>Preț mediu</th>
                <th>Comision real</th><th>În contract</th><th>Peste contract</th><th>Ține banii</th><th>La platformă acum</th><th>Viramente întârziate</th><th>30 de zile</th>
              </tr></thead>
              <tbody>
                {rows.map((r) => {
                  const t = trend(r);
                  const over = r.retainedPct != null && r.contractPct != null && r.retainedPct - r.contractPct > 0.05;
                  return (
                    <tr key={r.id}>
                      <td className="l"><i className="dot" style={{ background: r.color ?? "var(--accent)" }} />{r.name}</td>
                      <td>{r.events}</td>
                      <td>{lei(r.tickets)}</td>
                      <td>{lei(Math.round(r.gross))}</td>
                      <td>{lei(Math.round(r.avgPrice))}</td>
                      <td style={over ? { color: "var(--bad)" } : undefined}>{pct(r.retainedPct)}</td>
                      <td>{pct(r.contractPct)}</td>
                      <td>{r.overcharged ? <span className="tag bad">{lei(Math.round(r.overcharged))} lei</span> : <span className="sub2">—</span>}</td>
                      <td>{r.holdDays != null ? `${r.holdDays} zile` : "—"}</td>
                      <td>{lei(Math.round(r.atPlatform))}</td>
                      <td>{r.latePayouts ? <span className="tag warn">{r.latePayouts}{r.lateAmount ? ` · ${lei(Math.round(r.lateAmount))} lei` : ""}</span> : <span className="sub2">niciunul</span>}</td>
                      <td>{lei(r.last30)}{t != null ? <span className="sub2" style={{ color: t >= 0 ? "var(--ok)" : "var(--bad)" }}>{t >= 0 ? "+" : "−"}{Math.abs(t)}% față de luna dinainte</span> : null}</td>
                    </tr>
                  );
                })}
                {!rows.length ? <tr><td className="l sub" colSpan={12}>Încă nu sunt vânzări. Fișele apar după primele rapoarte.</td></tr> : null}
              </tbody>
            </table>
          </div>
          <p className="sub" style={{ marginTop: 10 }}>
            „Comision real” e cât a reținut platforma din încasări, din rapoartele ei; „în contract” e procentul din contractele evenimentelor. „Ține banii” e media, ponderată cu suma, de la vânzare până la virament. Diferențele se recuperează din <Link href="/evenimente">Decontul</Link> fiecărui eveniment, iar ofertele noi se compară în Canale.
          </p>
        </div>
      </div>
    </>
  );
}
