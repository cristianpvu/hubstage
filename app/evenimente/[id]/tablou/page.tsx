import { Header } from "@/components/Header";
import { requireEvent, pill } from "@/server/events";
import { computeDeclarations } from "@/server/calc/declaratii";
import { lei } from "@/components/format";

export const dynamic = "force-dynamic";

export default async function Tablou({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const event = await requireEvent(id);
  const rep = computeDeclarations(id);
  const { totals } = rep;
  return (
    <>
      <Header event={pill(event)} active="tablou" />
      <div className="wrap">
        <div className="ph"><div><h1>Tablou</h1><p>Vânzările confirmate de pe {rep.platforms.length} platforme.</p></div></div>
        <div className="kpis">
          <div className="kpi"><span>Încasat brut</span><b>{lei(totals.gross)}<small>lei</small></b></div>
          <div className="kpi"><span>Bilete vândute</span><b>{lei(totals.tickets)}{event.capacity ? <small>/{lei(event.capacity)}</small> : null}</b></div>
          <div className="kpi"><span>Taxe calculabile</span><b>{lei(rep.dueTotal)}<small>lei</small></b><em>{rep.gaps ? `${rep.gaps} declarații așteaptă reguli verificate` : "toate calculate"}</em></div>
          <div className="kpi"><span>Comisioane</span><b>{lei(totals.commission)}<small>lei</small></b></div>
        </div>
        <div className="panel" style={{ marginTop: 18, padding: 0 }}>
          <div className="ph2"><h3>Platforme</h3></div>
          <div className="scroll">
            <table className="dt">
              <thead><tr><th className="l">Platformă</th><th>Bilete</th><th>Brut</th><th>Comision</th><th>Net</th><th>Pondere</th></tr></thead>
              <tbody>
                {rep.platforms.map((p) => (
                  <tr key={p.platformId}>
                    <td className="l"><span className="dot" style={{ background: p.color ?? "var(--accent)" }} /> {p.name}</td>
                    <td>{lei(p.tickets)}</td><td>{lei(p.gross)}</td>
                    <td>{totals.gross ? ((p.commission / p.gross) * 100).toFixed(1) : 0}%</td>
                    <td>{lei(p.gross - p.commission)}</td>
                    <td>{totals.gross ? Math.round((p.gross / totals.gross) * 100) : 0}%</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
        <p className="sub" style={{ marginTop: 14 }}>
          De construit (vezi ARHITECTURA.md): vânzări pe zile, harta sălii, „De rezolvat”, ultimele vânzări. Referința vizuală: <a href="/prototip/tablou.html">prototipul</a>.
        </p>
      </div>
    </>
  );
}
