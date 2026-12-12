import Link from "next/link";
import { Header } from "@/components/Header";
import { Provenance, Gap } from "@/components/Provenance";
import { requireEvent, pill } from "@/server/events";
import { computeDeclarations } from "@/server/calc/declaratii";
import { lei, lei2 } from "@/components/format";

export const dynamic = "force-dynamic";

export default async function Declaratii({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const event = await requireEvent(id);
  const rep = computeDeclarations(id);
  return (
    <>
      <Header event={pill(event)} active="declaratii" />
      <div className="wrap">
        <div className="ph">
          <div>
            <h1>Declarații</h1>
            <p>{rep.lines.length} declarații pentru {event.name}, din vânzările de pe toate platformele. Calculate pe {rep.computedOn}.</p>
          </div>
          <div style={{ textAlign: "right" }}>
            <span className="sub">De plătit (doar ce se poate calcula)</span>
            <div className="big" style={{ fontSize: 56, color: "var(--pink)" }}>{lei(rep.dueTotal)} lei</div>
          </div>
        </div>

        {rep.gaps > 0 ? (
          <div className="panel" style={{ marginBottom: 18, borderColor: "var(--bad)" }}>
            <h3>{rep.gaps} din {rep.lines.length} declarații nu au încă o regulă verificată</h3>
            <p className="s">
              Nu afișăm sume estimate. Fiecare cotă trebuie legată de un citat din textul oficial în vigoare și confirmată de un om, în <Link href="/surse" style={{ borderBottom: "1px solid var(--accent)" }}>Surse</Link>.
            </p>
          </div>
        ) : null}

        <div className="panel" style={{ padding: 0 }}>
          <div className="ph2"><h3>Toate declarațiile</h3></div>
          <div className="scroll">
            <table className="dt">
              <thead>
                <tr><th className="l">Instituție</th><th className="l">Calcul și sursă</th><th>Sumă (lei)</th>{rep.platforms.map((p) => <th key={p.platformId}>{p.name}</th>)}</tr>
              </thead>
              <tbody>
                {rep.lines.map((l) => (
                  <tr key={l.id}>
                    <td className="l"><b>{l.label}</b><div className="sub2">{l.authority}</div></td>
                    <td className="l" style={{ maxWidth: 520, whiteSpace: "normal" }}>
                      {l.ok ? (<><div>{l.formula}</div><Provenance from={l.from} /></>) : <Gap text={l.gap} />}
                    </td>
                    <td>{l.ok ? <b>{lei2(l.amount)}</b> : "—"}</td>
                    {rep.platforms.map((p) => <td key={p.platformId}>{l.ok ? lei(l.byPlatform[p.platformId] ?? 0) : "—"}</td>)}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
        <p className="sub" style={{ marginTop: 14 }}>
          De construit: calendarul termenelor (din regulile de tip „termen”), generarea documentelor și pachetul ZIP. Referința vizuală: <a href="/prototip/declaratii.html">prototipul</a>.
        </p>
      </div>
    </>
  );
}
