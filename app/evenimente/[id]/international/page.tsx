import Link from "next/link";
import "../../../styles/pages/international.css";
import { Header } from "@/components/Header";
import { Provenance, Gap } from "@/components/Provenance";
import { requireEvent, pill } from "@/server/events";
import { countryOf, countryName, obligationsFor, packs, type ObligationView } from "@/server/legal/jurisdictions";
import { withholdings } from "@/server/calc/artisti-straini";
import { dateRo, lei2 } from "@/components/format";
import { addArtistAction, prepareAction, removeArtistAction, setCountryAction, toggleCertAction } from "./actions";

export const dynamic = "force-dynamic";

// Internațional: unde are loc evenimentul (pachetul de obligații al țării) și artiștii străini (impozitul reținut).
const TIP: Record<string, string> = {
  tva: "TVA", taxa_locala: "Taxe locale", drepturi_autor: "Drepturi de autor", artisti_straini: "Artiști străini", raportare: "Raportare", moneda: "Moneda",
};

function ObTable({ rows }: { rows: ObligationView[] }) {
  return (
    <div className="scroll">
      <table className="dt ob">
        <thead><tr><th className="l">Obligația</th><th className="l">Tip</th><th className="l">Unde</th><th className="l">Stare</th></tr></thead>
        <tbody>
          {rows.map((o) => (
            <tr key={o.id}>
              <td className="l">
                {o.label}
                {o.ok && o.from ? <Provenance from={o.from} /> : <Gap text={o.gap ?? ""} />}
                {!o.ok && o.source ? <div className="src">sursa oficială: {o.source.url ? <a href={o.source.url} target="_blank" rel="noreferrer">{o.source.title}</a> : o.source.title}</div> : null}
              </td>
              <td className="l">{TIP[o.tip] ?? o.tip}</td>
              <td className="l">{o.authority ?? "—"}</td>
              <td className="l">{o.ok ? <span className="tag ok">confirmat din sursa oficială</span> : <span className="tag warn">în pregătire</span>}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export default async function International({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ eroare?: string; mesaj?: string }> }) {
  const { id } = await params;
  const { eroare, mesaj } = await searchParams;
  const event = await requireEvent(id);
  const cc = countryOf(event);
  const abroad = cc !== "RO";
  const all = [...packs().values()].filter((p) => p.tara !== "EU").sort((a, b) => (a.tara === "RO" ? -1 : b.tara === "RO" ? 1 : a.nume.localeCompare(b.nume)));
  const obligations = obligationsFor(cc).filter((o) => abroad || o.tip === "artisti_straini");
  const country = obligations.filter((o) => o.jurisdiction === cc);
  const eu = obligations.filter((o) => o.jurisdiction === "EU");
  const ready = obligations.filter((o) => o.ok).length;
  const ws = withholdings(event);
  const due = ws.filter((w) => w.applies && w.ok).reduce((a, w) => a + (w.tax ?? 0), 0);
  const cur = ws[0]?.currency ?? (abroad ? "" : "RON");

  return (
    <>
      <Header event={pill(event)} active="international" />
      <div className="wrap pg-international">
        <div className="ph">
          <div>
            <h1>Internațional</h1>
            <p>Evenimente în altă țară și artiști străini: ce se datorează acolo, cui și până când, din sursele oficiale ale fiecărei țări.</p>
          </div>
          <div style={{ textAlign: "right" }}>
            <span className="sub">Are loc în</span>
            <div className="big" style={{ fontSize: 44 }}>{countryName(cc)}</div>
          </div>
        </div>
        {eroare ? <p className="tag bad" style={{ marginBottom: 12 }}>{eroare}</p> : null}
        {mesaj ? <p className="tag ok" style={{ marginBottom: 12 }}>{mesaj}</p> : null}

        <section className="panel">
          <div className="ph2"><h3>Unde are loc evenimentul</h3></div>
          <form className="row" action={setCountryAction.bind(null, id)}>
            <select name="country" defaultValue={cc} aria-label="Țara evenimentului">
              {all.map((p) => <option key={p.tara} value={p.tara}>{p.nume}</option>)}
            </select>
            <button className="btn">Salvează</button>
            <span className="sub">
              {abroad
                ? `Taxele și depunerile românești nu se aplică (Declarații și Depuneri le scot singure). Mai jos sunt obligațiile din ${countryName(cc)}${eu.length ? " și regulile UE" : ""}.`
                : "Evenimentul e în România: taxele și depunerile sunt în Declarații și Depuneri. Aici ții evidența artiștilor străini."}
            </span>
          </form>
        </section>

        <section className="panel" id="obligatii">
          <div className="ph2">
            <h3>{abroad ? `Obligații în ${countryName(cc)}` : "Obligații pentru artiștii străini (România)"}</h3>
            <div className="r">
              <span className="tag">{ready}/{obligations.length} gata</span>
              {ready < obligations.length ? (
                <form action={prepareAction.bind(null, id, cc)} style={{ display: "inline" }}><button className="btn">Pregătește acum</button></form>
              ) : null}
            </div>
          </div>
          <p className="sub" style={{ marginBottom: 8 }}>
            Fiecare cifră vine din textul oficial al țării, cu citatul exact. Ce e încă în pregătire îl completăm noi din sursa oficială; nu ai nimic de făcut.
          </p>
          <ObTable rows={country} />
          {eu.length ? (
            <>
              <h4 style={{ margin: "16px 0 6px", fontSize: 13 }}>Reguli UE (TVA pentru evenimente în statele membre)</h4>
              <ObTable rows={eu} />
            </>
          ) : null}
        </section>

        <section className="panel" id="artisti">
          <div className="ph2">
            <h3>Artiști străini</h3>
            <div className="r">{due ? <span className="tag">impozit reținut: {lei2(due)} {cur}</span> : null}</div>
          </div>
          <p className="sub" style={{ marginBottom: 8 }}>
            Pentru artiștii care nu sunt rezidenți în {countryName(cc)}, organizatorul reține impozitul din onorariu la plată și îl declară. Cota depinde de
            forma artistului (persoană fizică sau firmă) și de certificatul de rezidență fiscală, care trebuie să fie la dosar în ziua plății.
          </p>
          {ws.length ? (
            <div className="scroll">
              <table className="dt">
                <thead><tr><th className="l">Artist</th><th className="l">Rezidență</th><th>Onorariu</th><th className="l">Certificat</th><th className="l">Impozit reținut</th><th className="l">Termen</th><th /></tr></thead>
                <tbody>
                  {ws.map((w) => (
                    <tr key={w.eng.id}>
                      <td className="l">{w.eng.name}<span className="sub2">{w.eng.kind === "firma" ? "firmă" : "persoană fizică"}{w.eng.paid_on ? ` · plătit ${dateRo(w.eng.paid_on)}` : " · neplătit încă"}</span></td>
                      <td className="l">{countryName(w.eng.country)}</td>
                      <td>{lei2(w.eng.fee)} {w.eng.currency}</td>
                      <td className="l">
                        <form action={toggleCertAction.bind(null, id, w.eng.id, !w.eng.residence_cert)}>
                          {w.eng.residence_cert ? <span className="tag ok">la dosar</span> : <span className="tag warn">lipsește</span>}{" "}
                          <button className="mini-btn">{w.eng.residence_cert ? "nu mai e" : "l-am primit"}</button>
                        </form>
                      </td>
                      <td className="l">
                        {!w.applies ? <span className="sub2">{w.reason}</span>
                          : w.ok ? <>{lei2(w.tax ?? 0)} {w.currency}<span className="sub2">{w.rate}% din {lei2(w.base ?? 0)} {w.currency}{w.fxNote ? ` · ${w.fxNote}` : ""}</span>{w.from ? <Provenance from={w.from} /> : null}</>
                          : <Gap text={w.gap ?? ""} />}
                        {w.applies && w.missing.length ? <span className="sub2">lipsește: {w.missing.join("; ")}</span> : null}
                      </td>
                      <td className="l">{w.due ? dateRo(w.due) : w.applies ? <span className="sub2">{w.dueGap ? "în pregătire" : "—"}</span> : "—"}</td>
                      <td><form action={removeArtistAction.bind(null, id, w.eng.id)}><button className="mini-btn" aria-label={`Șterge ${w.eng.name}`}>șterge</button></form></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : <p className="sub">Niciun artist străin încă.</p>}
          <form className="row" style={{ marginTop: 12 }} action={addArtistAction.bind(null, id)}>
            <input type="text" name="name" className="w220" placeholder="numele de scenă sau al firmei" required aria-label="Artist" />
            <input type="text" name="country" className="w80" placeholder="țara (DE)" maxLength={2} required aria-label="Țara de rezidență" />
            <select name="kind" aria-label="Forma"><option value="persoana_fizica">persoană fizică</option><option value="firma">firmă</option></select>
            <input type="text" name="fee" inputMode="decimal" className="w120" placeholder="onorariu" required aria-label="Onorariu" />
            <input type="text" name="currency" className="w80" defaultValue="EUR" maxLength={3} aria-label="Moneda" />
            <input type="date" name="paid_on" aria-label="Data plății" />
            <label className="chk"><input type="checkbox" name="cert" />certificat de rezidență</label>
            <button className="btn">Adaugă</button>
          </form>
          {ws.some((w) => w.applies) ? (
            <p className="sub" style={{ marginTop: 10 }}>
              Declarația impozitului reținut e pregătită în <Link href={`/evenimente/${id}/depuneri`}>Depuneri</Link>
              {abroad ? `, pentru autoritatea din ${countryName(cc)}.` : ", pentru contabil (D100)."}
            </p>
          ) : null}
        </section>
      </div>
    </>
  );
}
