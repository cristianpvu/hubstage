import Link from "next/link";
import { Header } from "@/components/Header";
import { Provenance, Gap } from "@/components/Provenance";
import { currentUser, isAdmin } from "@/server/session";
import { requireEvent, pill } from "@/server/events";
import { permitsFor } from "@/server/permits";

export const dynamic = "force-dynamic";

const KIND: Record<string, string> = { concert: "concert", festival: "festival", teatru: "spectacol de teatru", film: "proiecție", conferinta: "conferință", sport: "eveniment sportiv" };

export default async function Avize({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const event = await requireEvent(id);
  const admin = isAdmin(await currentUser());
  const items = permitsFor(event);
  const confirmed = items.filter((i) => i.status === "obligatoriu").length;
  const docs = items.reduce((a, p) => a + p.documents.length, 0);
  const name = (pid: string) => items.find((p) => p.id === pid)?.name ?? pid;
  return (
    <>
      <Header event={pill(event)} active="avize" />
      <div className="wrap">
        <div className="ph">
          <div>
            <h1>Avize</h1>
            <p>Ce aprobări pot fi necesare pentru {KIND[event.kind] ?? event.kind}{event.outdoor ? " în aer liber" : ""}, în ordinea în care se obțin.</p>
          </div>
        </div>
        <div className="toolbar">
          <span className="sp" />
          {admin ? <Link className="btn ghost" href={`/evenimente/${event.id}/surse`}>Editează regulile</Link> : null}
        </div>

        <div className="kpis" style={{ gridTemplateColumns: "repeat(3,1fr)" }}>
          <div className="kpi"><span>Avize posibile</span><b>{items.length}</b><em>după tipul și locul evenimentului</em></div>
          <div className="kpi"><span>Confirmate pe sursă</span><b>{confirmed}</b><em>{confirmed ? "obligatorii, cu citat verificat" : "nicio regulă verificată încă"}</em></div>
          <Link className={`kpi${items.length - confirmed ? " hot" : ""}`} href={admin ? `/evenimente/${event.id}/surse` : "#"}><span>De confirmat</span><b>{items.length - confirmed}</b><em className={items.length - confirmed ? "dn" : undefined}>{items.length - confirmed ? "în verificare automată" : "toate confirmate"}</em></Link>
        </div>

        <div className="panel">
          <div className="ph2"><h3>Pașii, în ordine</h3><div className="r"><span className="tag">{docs} documente</span></div></div>
          <div className="scroll">
            <table className="dt">
              <thead><tr><th className="l">Pas</th><th className="l">Aviz</th><th className="l">După</th><th className="l">Documente</th><th className="l">Regula</th><th className="l">Stare</th></tr></thead>
              <tbody>
                {items.map((p, i) => (
                  <tr key={p.id}>
                    <td className="l"><b>{i + 1}</b></td>
                    <td className="l"><b>{p.name}</b><span className="sub2">{p.authority}</span></td>
                    <td className="l">{p.dependsOn.length ? p.dependsOn.map(name).join(", ") : "—"}</td>
                    <td className="l" style={{ whiteSpace: "normal", maxWidth: 300 }}>{p.documents.length ? p.documents.map((d) => d.nume).join(", ") : "—"}</td>
                    <td className="l" style={{ whiteSpace: "normal", maxWidth: 420 }}>{p.rule.ok ? <Provenance from={p.rule.from} /> : <Gap text={p.rule.gap} />}</td>
                    <td className="l"><span className={`tag ${p.status === "obligatoriu" ? "warn" : p.status === "nu_e_necesar" ? "ok" : "bad"}`}>{p.status === "obligatoriu" ? "obligatoriu" : p.status === "nu_e_necesar" ? "nu e necesar" : "de confirmat"}</span></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
        <div className="note" style={{ display: "flex", justifyContent: "space-between", marginTop: 14, color: "var(--m)", fontSize: 13 }}>
          <span>Termenele de depunere, încărcarea documentelor și cererile tip urmează.</span>
        </div>
      </div>
    </>
  );
}
