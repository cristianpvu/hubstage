import { Header } from "@/components/Header";
import { Provenance, Gap } from "@/components/Provenance";
import { currentUser } from "@/server/session";
import { requireEvent, pill } from "@/server/events";
import { computeDeclarations } from "@/server/calc/declaratii";
import { deadlineFor } from "@/server/calc/termene";
import { planFilings } from "@/server/filings/plan";
import { dateRo, lei, lei2 } from "@/components/format";

export const dynamic = "force-dynamic";

// Ce primesc artiștii din eveniment: remunerațiile datorate prin organismele de gestiune colectivă, calculate din
// vânzările de pe toate platformele, cu termenul și starea raportului. Aceleași cifre ca în Declarații și Depuneri.
const WHO: { id: string; titlu: string; cine: string }[] = [
  { id: "ucmr-ada", titlu: "Compozitori și textieri", cine: "prin UCMR-ADA, pentru muzica cântată" },
  { id: "credidam", titlu: "Artiști interpreți", cine: "prin CREDIDAM, pentru interpretările de pe înregistrări" },
  { id: "upfr", titlu: "Producători de muzică", cine: "prin UPFR, pentru fonogramele folosite" },
];

const STATUS: Record<string, { label: string; tag: string }> = {
  lipsa_date: { label: "se pregătește", tag: "warn" }, pregatit: { label: "gata de trimis", tag: "ok" }, aprobat: { label: "aprobat", tag: "ok" },
  trimis: { label: "trimis", tag: "ok" }, confirmat: { label: "înregistrat", tag: "ok" }, eroare: { label: "eroare", tag: "bad" },
};

export default async function Artisti({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const event = await requireEvent(id);
  const user = await currentUser();
  const rep = computeDeclarations(id);
  const filings = await planFilings(id, user?.id);
  const rows = WHO.map((w) => {
    const line = rep.lines.find((l) => l.id === w.id);
    const filing = filings.find((f) => f.obligation === `${w.id}.raport`);
    return { ...w, line, filing, due: line ? deadlineFor(w.id, event) : null };
  }).filter((r) => r.line && !(r.line.ok && r.line.amount === 0 && r.line.formula.startsWith("nu se aplică")));
  const total = rows.reduce((a, r) => a + (r.line?.ok ? r.line.amount : 0), 0);
  const pending = rows.filter((r) => !r.line?.ok).length;
  const perTicket = rep.totals.tickets ? total / rep.totals.tickets : 0;

  return (
    <>
      <Header event={pill(event)} active="artisti" />
      <div className="wrap">
        <div className="ph">
          <div>
            <h1>Artiști</h1>
            <p>Cât primesc creatorii muzicii din {event.name}, din vânzările de pe toate platformele, și când ajung banii la ei.</p>
          </div>
          <div style={{ textAlign: "right" }}>
            <span className="sub">{pending ? "Ajung la artiști, din ce se poate calcula" : "Ajung la artiști"}</span>
            <div className="big" style={{ fontSize: 56, color: "var(--pink)" }}>{lei(Math.round(total))} lei</div>
          </div>
        </div>

        <div className="kpis" style={{ gridTemplateColumns: "repeat(3,1fr)" }}>
          <div className="kpi"><span>Din fiecare bilet</span><b>{lei2(perTicket)}<small>lei</small></b><em>în medie, din {lei(rep.totals.tickets)} bilete vândute</em></div>
          <div className="kpi"><span>Organisme care primesc</span><b>{rows.length}</b><em>{rows.map((r) => r.id.toUpperCase()).join(", ")}</em></div>
          <div className="kpi"><span>Rapoarte trimise la timp</span><b>{rows.filter((r) => ["trimis", "confirmat"].includes(r.filing?.status ?? "")).length}<small>/ {rows.length}</small></b><em>HubStage le pregătește și le trimite la termen</em></div>
        </div>

        <div className="stack" style={{ gap: 14 }}>
          {rows.map((r) => {
            const l = r.line!;
            const st = r.filing ? STATUS[r.filing.status] ?? { label: r.filing.status, tag: "warn" } : null;
            return (
              <div key={r.id} className="panel">
                <div className="ph2">
                  <h3>{r.titlu} <span style={{ color: "var(--m)", fontWeight: 400 }}>· {r.cine}</span></h3>
                  <div className="r">{st ? <span className={`tag ${st.tag}`}>raport: {st.label}</span> : null}</div>
                </div>
                <div style={{ display: "grid", gridTemplateColumns: "220px 1fr", gap: 18, alignItems: "start", marginTop: 8 }}>
                  <div>
                    <div className="big" style={{ fontSize: 40 }}>{l.ok ? `${lei(Math.round(l.amount))} lei` : "—"}</div>
                    <p className="sub" style={{ marginTop: 8 }}>
                      {r.due?.ok ? `termen: ${dateRo(r.due.date)}` : "termen în pregătire"}
                      {r.filing?.recipient ? <><br />către {r.filing.recipient}</> : null}
                    </p>
                  </div>
                  <div>
                    {l.ok ? (
                      <>
                        <p className="sub" style={{ marginBottom: 6 }}>{l.formula}</p>
                        {rep.platforms.length > 1 ? (
                          <p className="sub" style={{ marginBottom: 6 }}>
                            {rep.platforms.map((p) => `${p.name} ${lei(l.byPlatform[p.platformId] ?? 0)} lei`).join(" · ")}
                          </p>
                        ) : null}
                        <Provenance from={l.from} />
                      </>
                    ) : <Gap text={l.gap} />}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
        <p className="sub" style={{ marginTop: 14 }}>
          Sumele vin din aceleași vânzări confirmate ca Declarațiile; rapoartele de calcul pleacă din Depuneri, cu termenul legal.
        </p>
      </div>
    </>
  );
}
