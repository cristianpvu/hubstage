import Link from "next/link";
import "../../../styles/pages/international.css";
import { Header } from "@/components/Header";
import { Provenance, Gap } from "@/components/Provenance";
import { requireEvent, pill } from "@/server/events";
import { countryOf, countryName, obligationsFor, packs, type ObligationView } from "@/server/legal/jurisdictions";
import { withholdings } from "@/server/calc/artisti-straini";
import { dateRo, lei, money } from "@/components/format";
import { plural, t } from "@/i18n";
import { addArtistAction, prepareAction, removeArtistAction, setCountryAction, toggleCertAction } from "./actions";

export const dynamic = "force-dynamic";

// Internațional: unde are loc evenimentul (pachetul de obligații al țării) și artiștii străini (impozitul reținut).
const kindName = (k: string) => ({
  tva: t("TVA", "VAT"), taxa_locala: t("Taxe locale", "Local taxes"), drepturi_autor: t("Drepturi de autor", "Copyright"),
  artisti_straini: t("Artiști străini", "Foreign artists"), raportare: t("Raportare", "Reporting"), moneda: t("Moneda", "Currency"),
} as Record<string, string>)[k] ?? k;

/** O obligație: numele, tipul și autoritatea; temeiul legal (citatul) se deschide la cerere. */
function Obligations({ rows }: { rows: ObligationView[] }) {
  return (
    <ul className="obl">
      {rows.map((o) => (
        <li key={o.id} className={o.ok ? "ok" : undefined}>
          <details>
            <summary>
              <span className="what">
                <b>{o.label}</b>
                <small>{kindName(o.tip)}{o.authority ? ` · ${o.authority}` : ""}</small>
              </span>
              <span className={`tag${o.ok ? " ok" : ""}`}>{o.ok ? t("confirmat", "confirmed") : t("în pregătire", "being prepared")}</span>
              <span className="chev" aria-hidden="true" />
            </summary>
            <div className="basis">
              {o.ok && o.from ? <Provenance from={o.from} /> : <Gap text={o.gap ?? ""} />}
              {!o.ok && o.source ? (
                <p className="note">{t("Sursa oficială", "Official source")}: {o.source.url ? <a href={o.source.url} target="_blank" rel="noreferrer">{o.source.title}</a> : o.source.title}</p>
              ) : null}
            </div>
          </details>
        </li>
      ))}
    </ul>
  );
}

export default async function International({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ eroare?: string; mesaj?: string }> }) {
  const { id } = await params;
  const { eroare, mesaj } = await searchParams;
  const event = await requireEvent(id);
  const cc = countryOf(event);
  const abroad = cc !== "RO";
  const all = [...packs().values()].filter((p) => p.tara !== "EU").map((p) => ({ cc: p.tara, name: countryName(p.tara) }))
    .sort((a, b) => (a.cc === "RO" ? -1 : b.cc === "RO" ? 1 : a.name.localeCompare(b.name)));
  const obligations = obligationsFor(cc).filter((o) => abroad || o.tip === "artisti_straini");
  const country = obligations.filter((o) => o.jurisdiction === cc);
  const eu = obligations.filter((o) => o.jurisdiction === "EU");
  const ready = obligations.filter((o) => o.ok).length;
  const ws = withholdings(event);
  const due = ws.filter((w) => w.applies && w.ok).reduce((a, w) => a + (w.tax ?? 0), 0);
  const cur = ws[0]?.currency ?? (abroad ? "EUR" : "RON");
  const noCert = ws.filter((w) => !w.eng.residence_cert).length;

  return (
    <>
      <Header event={pill(event)} active="international" />
      <div className="wrap pg-international">
        <div className="ph">
          <div>
            <h1>{t("Internațional", "International")}</h1>
            <p>{t(
              "Evenimente în altă țară și artiști străini: ce se datorează, cui și până când, din sursele oficiale ale fiecărei țări.",
              "Events abroad and foreign artists: what's owed, to whom and by when, from each country's official sources.",
            )}</p>
          </div>
        </div>

        {eroare ? <div className="alert" role="alert"><b>{t("Nu s-a putut salva.", "Couldn't save.")}</b>{eroare}</div> : null}
        {mesaj ? <div className="alert ok" role="status"><b>{t("Gata.", "Done.")}</b>{mesaj}</div> : null}

        <div className="kpis k4">
          <div className="kpi place">
            <span>{t("Are loc în", "Takes place in")}</span>
            <b>{countryName(cc)}</b>
            <form action={setCountryAction.bind(null, id)} className="cc">
              <select className="ctl" name="country" defaultValue={cc} aria-label={t("Țara evenimentului", "Event country")}>
                {all.map((p) => <option key={p.cc} value={p.cc}>{p.name}</option>)}
              </select>
              <button className="btn ghost sm">{t("Schimbă", "Change")}</button>
            </form>
          </div>
          <div className="kpi">
            <span>{t("Obligații confirmate", "Obligations confirmed")}</span>
            <b>{ready}<small>/{obligations.length}</small></b>
            <em>{ready === obligations.length ? t("toate, din sursele oficiale", "all, from official sources") : t("restul le completăm noi", "we're completing the rest")}</em>
          </div>
          <div className={`kpi${noCert ? " warn" : ""}`}>
            <span>{t("Artiști străini", "Foreign artists")}</span>
            <b>{ws.length}</b>
            <em>{!ws.length ? t("niciunul adăugat", "none added") : noCert ? t(`${noCert} fără certificat de rezidență`, `${noCert} without a residence certificate`) : t("toate certificatele la dosar", "all certificates on file")}</em>
          </div>
          <div className="kpi">
            <span>{t("Impozit de reținut", "Tax to withhold")}</span>
            <b>{lei(Math.round(due))}<small>{cur}</small></b>
            <em>{t("din onorariile artiștilor nerezidenți", "from non-resident artists' fees")}</em>
          </div>
        </div>

        <section className="panel" id="obligatii">
          <div className="ph2">
            <h3>{abroad ? t(`Obligații în ${countryName(cc)}`, `Obligations in ${countryName(cc)}`) : t("Obligații pentru artiștii străini", "Obligations for foreign artists")}</h3>
            <div className="r">
              {ready < obligations.length ? (
                <form action={prepareAction.bind(null, id, cc)}><button className="btn ghost sm">{t("Pregătește acum", "Prepare now")}</button></form>
              ) : null}
            </div>
          </div>
          <p className="note lead">
            {abroad
              ? t("Taxele și depunerile românești nu se aplică acestui eveniment. Fiecare obligație de mai jos vine din textul oficial al țării; deschide-o ca să vezi citatul.",
                "Romanian taxes and filings don't apply to this event. Each obligation below comes from the country's official text; open it to see the quote.")
              : t("Evenimentul e în România: taxele și depunerile sunt în Declarații și Depuneri. Aici sunt obligațiile pentru artiștii străini; deschide una ca să vezi temeiul legal.",
                "The event is in Romania: taxes and filings are under Taxes and Filings. Here are the obligations for foreign artists; open one to see its legal basis.")}
          </p>
          <Obligations rows={country} />
          {eu.length ? (
            <>
              <h4 className="sub-h">{t("Reguli UE (TVA pentru evenimente în statele membre)", "EU rules (VAT for events in member states)")}</h4>
              <Obligations rows={eu} />
            </>
          ) : null}
        </section>

        <section className="panel" id="artisti">
          <div className="ph2">
            <h3>{t("Artiști străini", "Foreign artists")}</h3>
            <div className="r"><span className="tag">{ws.length} {plural(ws.length, ["artist", "artiști"], ["artist", "artists"])}</span></div>
          </div>
          <p className="note lead">
            {t(`Pentru artiștii care nu sunt rezidenți în ${countryName(cc)}, organizatorul reține impozitul din onorariu la plată și îl declară. Cota depinde de forma artistului (persoană fizică sau firmă) și de certificatul de rezidență fiscală, care trebuie să fie la dosar în ziua plății.`,
              `For artists who aren't resident in ${countryName(cc)}, the organizer withholds tax from the fee at payment and declares it. The rate depends on whether the artist is an individual or a company, and on the tax residence certificate, which must be on file on the payment day.`)}
          </p>
          {ws.length ? (
            <div className="scroll">
              <table className="dt arts">
                <thead><tr>
                  <th className="l">{t("Artist", "Artist")}</th><th className="l">{t("Rezidență", "Residence")}</th><th>{t("Onorariu", "Fee")}</th>
                  <th className="l">{t("Certificat", "Certificate")}</th><th>{t("Impozit reținut", "Tax withheld")}</th><th className="l">{t("Termen", "Deadline")}</th><th />
                </tr></thead>
                <tbody>
                  {ws.map((w) => (
                    <tr key={w.eng.id}>
                      <td className="l"><b className="nm">{w.eng.name}</b><span className="sub2">{w.eng.kind === "firma" ? t("firmă", "company") : t("persoană fizică", "individual")} · {w.eng.paid_on ? t(`plătit ${dateRo(w.eng.paid_on)}`, `paid ${dateRo(w.eng.paid_on)}`) : t("neplătit încă", "not paid yet")}</span></td>
                      <td className="l">{countryName(w.eng.country)}</td>
                      <td>{money(w.eng.fee, w.eng.currency, true)}</td>
                      <td className="l">
                        <form action={toggleCertAction.bind(null, id, w.eng.id, !w.eng.residence_cert)} className="cert">
                          {w.eng.residence_cert ? <span className="tag ok">{t("la dosar", "on file")}</span> : <span className="tag warn">{t("lipsește", "missing")}</span>}
                          <button className="lnk">{w.eng.residence_cert ? t("anulează", "undo") : t("l-am primit", "received")}</button>
                        </form>
                      </td>
                      <td>
                        {!w.applies ? <span className="sub2">{w.reason}</span>
                          : w.ok ? <><b>{money(w.tax ?? 0, w.currency, true)}</b><span className="sub2">{t(`${w.rate}% din ${money(w.base ?? 0, w.currency, true)}`, `${w.rate}% of ${money(w.base ?? 0, w.currency, true)}`)}</span></>
                          : <span className="tag">{t("în pregătire", "being prepared")}</span>}
                        {w.applies && w.missing.length ? <span className="sub2 warn">{t("lipsește", "missing")}: {w.missing.join("; ")}</span> : null}
                      </td>
                      <td className="l">{w.due ? dateRo(w.due) : "—"}</td>
                      <td><form action={removeArtistAction.bind(null, id, w.eng.id)}><button className="x" aria-label={t(`Șterge ${w.eng.name}`, `Remove ${w.eng.name}`)}>×</button></form></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : null}

          <form className="fields add" action={addArtistAction.bind(null, id)}>
            <label className="fld wide"><span>{t("Artist sau firmă", "Artist or company")}</span><input className="ctl" type="text" name="name" placeholder={t("numele de scenă sau al firmei", "stage or company name")} required /></label>
            <label className="fld"><span>{t("Țara de rezidență", "Residence country")}</span><input className="ctl" type="text" name="country" placeholder="DE" maxLength={2} required /></label>
            <label className="fld"><span>{t("Forma", "Type")}</span>
              <select className="ctl" name="kind"><option value="persoana_fizica">{t("persoană fizică", "individual")}</option><option value="firma">{t("firmă", "company")}</option></select></label>
            <label className="fld"><span>{t("Onorariu", "Fee")}</span><input className="ctl" type="text" name="fee" inputMode="decimal" placeholder="0" required /></label>
            <label className="fld"><span>{t("Moneda", "Currency")}</span><input className="ctl" type="text" name="currency" defaultValue="EUR" maxLength={3} /></label>
            <label className="fld"><span>{t("Data plății", "Payment date")}</span><input className="ctl" type="date" name="paid_on" /></label>
            <label className="ck"><input type="checkbox" name="cert" />{t("certificat de rezidență la dosar", "residence certificate on file")}</label>
            <div className="acts"><button className="btn">{t("Adaugă artistul", "Add artist")}</button></div>
          </form>
          {ws.some((w) => w.applies) ? (
            <p className="note" style={{ marginTop: 12 }}>
              {t("Declarația impozitului reținut e pregătită în ", "The withholding tax return is ready under ")}
              <Link href={`/evenimente/${id}/depuneri`}>{t("Depuneri", "Filings")}</Link>
              {abroad ? t(`, pentru autoritatea din ${countryName(cc)}.`, `, for the authority in ${countryName(cc)}.`) : t(", pentru contabil (D100).", ", for your accountant (D100).")}
            </p>
          ) : null}
        </section>
      </div>
    </>
  );
}
