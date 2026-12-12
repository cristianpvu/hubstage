import { Header } from "@/components/Header";
import { Provenance, Gap } from "@/components/Provenance";
import { requireEvent, pill } from "@/server/events";
import { permitsFor } from "@/server/permits";

export const dynamic = "force-dynamic";

export default async function Avize({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const event = await requireEvent(id);
  const items = permitsFor(event);
  const confirmed = items.filter((i) => i.status === "obligatoriu").length;
  return (
    <>
      <Header event={pill(event)} active="avize" />
      <div className="wrap">
        <div className="ph">
          <div>
            <h1>Avize</h1>
            <p>
              {items.length} avize posibile pentru {event.name} ({event.kind}{event.outdoor ? ", în aer liber" : ""}). {confirmed} confirmate pe sursă, {items.length - confirmed} de confirmat.
            </p>
          </div>
        </div>
        <div className="stack">
          {items.map((p, i) => (
            <div key={p.id} className="panel">
              <div style={{ display: "flex", justifyContent: "space-between", gap: 16, alignItems: "flex-start" }}>
                <div>
                  <h3>{i + 1}. {p.name}</h3>
                  <p className="s">{p.authority}{p.dependsOn.length ? ` · după: ${p.dependsOn.join(", ")}` : ""}</p>
                </div>
                <span className={`tag ${p.status === "obligatoriu" ? "ok" : "warn"}`}>{p.status === "obligatoriu" ? "obligatoriu" : "de confirmat"}</span>
              </div>
              <div style={{ marginTop: 10 }}>{p.rule.ok ? <Provenance from={p.rule.from} /> : <Gap text={p.rule.gap} />}</div>
              {p.documents.length ? (
                <ul className="sub" style={{ marginTop: 10, paddingLeft: 18 }}>
                  {p.documents.map((d) => <li key={d.nume}>{d.nume}</li>)}
                </ul>
              ) : null}
            </div>
          ))}
        </div>
        <p className="sub" style={{ marginTop: 14 }}>
          De construit: termene de depunere, încărcarea documentelor, statusul fiecărui dosar, generarea cererilor tip.
        </p>
      </div>
    </>
  );
}
