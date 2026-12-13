import "../../../styles/pages/depuneri.css";
import { Header } from "@/components/Header";
import { requireEvent, pill } from "@/server/events";
import { requireUser } from "@/server/session";
import { obligations, planFilings, type FilingDoc } from "@/server/filings/plan";
import { smtpConfigured, BANKS, isSignatureGap } from "@/server/filings/send";
import { organizationOf } from "@/server/company";
import { getDb, json } from "@/server/db";
import { dateRo, dayMonth, money, monthLong, monthShort } from "@/components/format";
import { filingName, uploadName } from "@/i18n-data";
import { plural, t } from "@/i18n";
import { approveAction, planAction, saveOrgAction, uploadAction, markSentAction, markPaidAction } from "./actions";

export const dynamic = "force-dynamic";

const STATUS = (): Record<string, { label: string; tag: string }> => ({
  lipsa_date: { label: t("lipsesc date", "missing info"), tag: "warn" },
  pregatit: { label: t("gata de aprobat", "ready to approve"), tag: "ok" },
  aprobat: { label: t("aprobat", "approved"), tag: "ok" },
  trimis: { label: t("trimis", "sent"), tag: "ok" },
  confirmat: { label: t("încheiat", "done"), tag: "ok" },
  eroare: { label: t("eroare", "error"), tag: "bad" },
});
const CANAL = (c: string | null) =>
  ({ email: t("email la instituție", "email to the institution"), contabil: t("email la contabil", "email to your accountant"), plata: t("plată din contul firmei", "payment from the company account"), portal: t("portalul instituției", "the institution's portal") })[c ?? ""] ?? c ?? "";

// Suma unei depuneri de plată, din documentul generat de plan (pagina nu recalculează nimic).
function amountOf(f: { body: string | null }): number {
  const m = f.body?.match(/Suma calculată: ([\d.,]+) lei/);
  return m ? Number(m[1].replace(/\./g, "").replace(",", ".")) : 0;
}

export default async function Depuneri({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ mesaj?: string; eroare?: string }> }) {
  const { id } = await params;
  const { mesaj, eroare } = await searchParams;
  const user = await requireUser();
  const event = await requireEvent(id);
  const org = organizationOf(user.id);
  // La fiecare deschidere le refacem din datele de acum (fără AI, o secundă): sume, termene, adrese mereu la zi.
  const filings = await planFilings(id, user.id);
  const obl = new Map(obligations().map((o) => [o.id, o]));
  const contacts = new Map((getDb().prepare("SELECT institution_id, page_url, quote FROM institution_contacts WHERE status = 'verificat'").all() as { institution_id: string; page_url: string; quote: string }[]).map((c) => [c.institution_id, c]));
  const st = STATUS();
  const count = (...s: string[]) => filings.filter((f) => s.includes(f.status)).length;
  const done = count("trimis", "confirmat"), ready = count("pregatit", "aprobat"), blocked = count("lipsa_date", "eroare");
  const now = new Date().toISOString().slice(0, 10);
  const next = filings.filter((f) => f.due_on && f.due_on >= now && !["trimis", "confirmat"].includes(f.status))[0];

  return (
    <>
      <Header event={pill(event)} active="depuneri" />
      <div className="wrap pg-dep">
        <div className="ph">
          <div>
            <h1>{t("Depuneri", "Filings")}</h1>
            <p>{t(`Tot ce trebuie trimis pentru ${event.name}. Documentele sunt completate din vânzări și din regulile verificate, iar adresele instituțiilor sunt luate de pe paginile lor oficiale. Tu verifici și aprobi.`, `Everything that has to be filed for ${event.name}. Documents are filled in from sales and verified rules, and institution addresses come from their official pages. You check and approve.`)}</p>
          </div>
          <form action={planAction.bind(null, id)}><button className="btn ghost">{t("Recalculează", "Recalculate")}</button></form>
        </div>

        {mesaj ? <div className="alert ok"><b>{t("Gata", "Done")}</b>{mesaj}</div> : null}
        {eroare ? <div className="alert"><b>{t("Atenție", "Heads up")}</b>{eroare}</div> : null}

        <div className="kpis k4">
          <div className="kpi"><span>{t("Depuneri", "Filings")}</span><b>{filings.length}</b><em>{t("pentru acest eveniment", "for this event")}</em></div>
          <div className="kpi"><span>{t("Gata de aprobat", "Ready to approve")}</span><b>{ready}</b><em>{ready ? t("documentele sunt complete", "documents are complete") : "—"}</em></div>
          <div className={`kpi${blocked ? " warn" : ""}`}><span>{t("Lipsesc date", "Missing info")}</span><b>{blocked}</b><em>{blocked ? t("vezi ce lipsește la fiecare", "see what each one needs") : t("nimic de completat", "nothing to fill in")}</em></div>
          <div className="kpi"><span>{t("Următorul termen", "Next deadline")}</span><b>{next?.due_on ? dayMonth(next.due_on) : "—"}</b><em>{next ? filingName(next.obligation, obl.get(next.obligation)?.nume ?? next.obligation) : t(`${done} ${plural(done, ["încheiată", "încheiate"], ["done", "done"])}`, `${done} done`)}</em></div>
        </div>

        <section className="panel org">
          <div className="ph2">
            <h3>{t("Firma organizatoare", "Organizing company")}</h3>
            {org ? <div className="r"><span className="sub">{t("din registrul ANAF", "from the ANAF register")}</span></div> : null}
          </div>
          {org ? (
            <dl className="orgd">
              <div><dt>{t("Denumire", "Name")}</dt><dd>{org.denumire}</dd></div>
              <div><dt>CUI</dt><dd>{org.cui}</dd></div>
              <div><dt>{t("Sediu", "Registered office")}</dt><dd>{org.adresa}</dd></div>
              <div><dt>{t("TVA", "VAT")}</dt><dd>{org.platitor_tva ? t("plătitoare", "registered") : t("neplătitoare", "not registered")}</dd></div>
            </dl>
          ) : <p className="note">{t("Spune-ne doar CUI-ul: denumirea, sediul și statutul de TVA le luăm de la ANAF.", "Just give us the tax ID (CUI): we get the name, registered office and VAT status from ANAF.")}</p>}
          <form action={saveOrgAction.bind(null, id)} className="fields" style={{ gridTemplateColumns: "180px 1fr 1fr auto", marginTop: 14 }}>
            <label className="fld"><span>CUI</span><input className="ctl" type="text" name="cui" defaultValue={org?.cui ?? ""} required /></label>
            <label className="fld"><span>{t("Cine semnează", "Who signs")}</span><input className="ctl" type="text" name="reprezentant" placeholder={t("reprezentantul legal", "the legal representative")} defaultValue={org?.reprezentant ?? user.name} /></label>
            <label className="fld"><span>{t("Emailul contabilului", "Accountant's email")}</span><input className="ctl" type="email" name="email_contabil" placeholder={t("pentru situația de TVA", "for the VAT statement")} defaultValue={org?.email_contabil ?? ""} /></label>
            <button className="btn ghost">{org ? t("Actualizează", "Update") : t("Preia de la ANAF", "Load from ANAF")}</button>
          </form>
        </section>

        <section className="panel">
          <div className="ph2">
            <h3>{t("Ce trebuie depus", "What to file")}</h3>
            <div className="r"><span className="sub">{t("în ordinea termenelor", "by deadline")}{smtpConfigured() ? "" : t(" · la aprobare pregătim mesajul, tu îl trimiți din emailul tău", " · on approval we prepare the message, you send it from your email")}</span></div>
          </div>
          {!filings.length ? <p className="note">{t("Nu e nimic de depus pentru acest eveniment.", "There's nothing to file for this event.")}</p> : null}
          <ol className="fil">
            {filings.map((f) => {
              const o = obl.get(f.obligation);
              const docs = json<FilingDoc[]>(f.documents, []);
              const missing = json<string[]>(f.missing, []);
              const c = f.institution_id ? contacts.get(f.institution_id) : undefined;
              const s = st[f.status] ?? { label: f.status, tag: "warn" };
              const closed = f.status === "trimis" || f.status === "confirmat";
              const upName = (n: string) => { const u = o?.incarcari.find((x) => x.nume === n); return u ? uploadName(u.id, u.nume) : n; };
              const amount = amountOf(f);
              return (
                <li key={f.id} id={`o-${f.obligation}`} className={`filing${closed ? " closed" : ""}`}>
                  <div className="due">{f.due_on ? <><b>{Number(f.due_on.slice(8, 10))}</b><span>{monthShort(Number(f.due_on.slice(5, 7)) - 1)}</span></> : <span>—</span>}</div>
                  <div className="body">
                    <div className="top">
                      <div>
                        <h4>{filingName(f.obligation, o?.nume ?? f.subject ?? f.obligation)}{f.period ? <span className="per"> · {monthLong(Number(f.period.slice(5, 7)) - 1)} {f.period.slice(0, 4)}</span> : null}</h4>
                        <p>{CANAL(f.channel)}{f.recipient ? ` · ${f.recipient}` : ""}{amount ? ` · ${money(amount, "RON", true)}` : ""}{f.due_on ? ` · ${t("termen", "due")} ${dateRo(f.due_on)}` : ""}</p>
                        {c ? <p className="src" title={c.quote}>{t("adresă verificată pe ", "address checked on ")}<a href={c.page_url} target="_blank" rel="noreferrer">{t("pagina oficială a instituției", "the institution's official page")}</a></p> : null}
                      </div>
                      <span className={`tag ${s.tag}`}>{s.label}</span>
                    </div>

                    {docs.length ? (
                      <div className="docs">
                        {docs.map((d) => (
                          <a key={d.fisier} className="doc" href={`/api/filings/${id}/${encodeURIComponent(d.fisier)}`} target="_blank" rel="noreferrer">
                            <em>{d.fisier.endsWith(".eml") ? "EML" : d.generat ? "PDF" : t("încărcat", "uploaded")}</em>{(d.generat ? d.nume : upName(d.nume)).slice(0, 70)}
                          </a>
                        ))}
                      </div>
                    ) : null}

                    {missing.length ? (
                      <ul className="miss">
                        {missing.map((m) => <li key={m}>{upName(m)}</li>)}
                      </ul>
                    ) : null}

                    {f.error ? <p className="err">{f.error}</p> : null}

                    {!closed ? (
                      <div className="acts">
                        {f.status === "aprobat" && f.channel === "plata" ? (
                          <form action={markPaidAction.bind(null, id, f.id)} className="pay">
                            <label className="fld"><span>{t("Banca", "Bank")}</span><select className="ctl" name="bank" defaultValue={BANKS[0]}>{BANKS.map((b) => <option key={b}>{b}</option>)}</select></label>
                            <label className="fld"><span>{t("Suma plătită", "Amount paid")}</span><input className="ctl" name="amount" inputMode="decimal" defaultValue={amount ? String(amount) : ""} required /></label>
                            <label className="fld"><span>{t("Referința din extras", "Statement reference")}</span><input className="ctl" name="ref" placeholder={t("opțional", "optional")} /></label>
                            <button className="btn">{t("Marchează plătit", "Mark as paid")}</button>
                          </form>
                        ) : f.status === "aprobat" ? (
                          <form action={markSentAction.bind(null, id, f.id)} className="pay">
                            <label className="fld"><span>{t("Număr de înregistrare", "Registration number")}</span><input className="ctl" name="ref" placeholder={t("opțional, din răspunsul instituției", "optional, from the institution's reply")} /></label>
                            <button className="btn">{t("Marchează trimis", "Mark as sent")}</button>
                          </form>
                        ) : null}
                        {f.status === "pregatit" || f.status === "eroare" ? (
                          <form action={approveAction.bind(null, id, f.id)}><button className="btn">{f.channel === "plata" ? t("Aprobă plata", "Approve payment") : smtpConfigured() ? t("Aprobă și trimite", "Approve and send") : t("Aprobă", "Approve")}</button></form>
                        ) : null}
                        <details className="up">
                          <summary>{missing.some(isSignatureGap) ? t("Încarcă documentele semnate", "Upload the signed documents") : t("Încarcă un document", "Upload a document")}</summary>
                          <form action={uploadAction.bind(null, id, f.id)} className="upf">
                            <select name="name" className="ctl" defaultValue="" required>
                              <option value="" disabled>{t("Ce document…", "Which document…")}</option>
                              {(o?.incarcari ?? []).map((u) => <option key={u.id} value={u.nume}>{uploadName(u.id, u.nume).slice(0, 60)}</option>)}
                              {docs.filter((d) => d.generat && d.fisier.endsWith(".pdf")).map((d) => <option key={d.fisier} value={`${d.nume} (semnat)|||${d.fisier}`}>{t(`Varianta semnată: ${d.nume.slice(0, 45)}`, `Signed copy: ${d.nume.slice(0, 45)}`)}</option>)}
                            </select>
                            <label className="filebtn"><input type="file" name="file" accept="application/pdf" required /><span className="btn ghost sm">{t("Alege PDF-ul", "Choose PDF")}</span></label>
                            <button className="btn sm">{t("Încarcă", "Upload")}</button>
                          </form>
                        </details>
                      </div>
                    ) : (
                      <p className="ok">{(f as typeof f & { confirmation?: string | null }).confirmation ?? (f.sent_at ? `${t("trimis pe", "sent on")} ${dateRo(f.sent_at)}` : "")}</p>
                    )}
                  </div>
                </li>
              );
            })}
          </ol>
        </section>
      </div>
    </>
  );
}
