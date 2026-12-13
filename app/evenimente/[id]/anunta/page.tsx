import Link from "next/link";
import "../../../styles/pages/anunta.css";
import { Header } from "@/components/Header";
import { requireUser } from "@/server/session";
import { requireEvent, pill } from "@/server/events";
import { announceDrafts } from "@/server/announce";
import { messagesOf } from "@/server/channels";
import { dateRo } from "@/components/format";
import { plural, t } from "@/i18n";
import { announceAction } from "./actions";
import { Lansare } from "./Lansare";
import { today } from "@/server/legal/rules";

export const dynamic = "force-dynamic";

/** Linkul care deschide mesajul gata completat în clientul de email al organizatorului. */
const mailto = (to: string[], subject: string, body: string) =>
  `mailto:${to.map(encodeURIComponent).join(",")}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;

// După crearea evenimentului: anunță platformele, contabilul, sala și partenerii dintr-un singur ecran.
export default async function Anunta({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ gata?: string; fara?: string; eroare?: string; ok?: string }> }) {
  const { id } = await params;
  const sp = await searchParams;
  const user = await requireUser();
  const event = await requireEvent(id);
  const drafts = announceDrafts(event, user);
  const sent = messagesOf(id).filter((m) => m.kind === "anunt_eveniment");
  const n = Number(sp.gata ?? 0);

  return (
    <>
      <Header event={pill(event)} active="anunta" />
      <div className="wrap pg-anunta">
        <div className="ph">
          <div>
            <h1>{t("Lansare", "Launch")}</h1>
            <p>{t("Pune evenimentul live pe toate canalele: verifici ce lipsește, scrii prezentarea o dată, anunți pe toată lumea și urmărești fiecare canal până se vând bilete.", "Put the event live on every channel: check what's missing, write the description once, let everyone know and follow each channel until tickets sell.")}</p>
          </div>
          <div><Link className="btn ghost" href={`/evenimente/${id}/tablou`}>{t("Mergi la Tablou", "Go to Dashboard")}</Link></div>
        </div>
        {sp.gata ? <div className="alert ok"><b>{t("Gata", "Done")}</b>{`${n} ${plural(n, ["mesaj pregătit", "mesaje pregătite"], ["message ready", "messages ready"])}`}{t(": deschide-le mai jos în emailul tău și trimite-le.", ": open them below in your email and send them.")}{sp.fara ? t(` Fără adresă: ${sp.fara}.`, ` No address: ${sp.fara}.`) : ""}</div> : null}
        {sp.eroare ? <div className="alert"><b>{t("Atenție", "Heads up")}</b>{sp.eroare}</div> : null}
        {sp.ok ? <div className="alert ok"><b>{t("Salvat", "Saved")}</b>{sp.ok}</div> : null}

        <Lansare event={event} userId={user.id} now={today()} />

        <div className="ph2 sec"><h3>{t("Anunță pe toată lumea", "Let everyone know")}</h3><div className="r"><span className="sub">{t("mesajele sunt gata scrise; le verifici, apoi le deschizi în emailul tău", "the messages are already written; check them, then open them in your email")}</span></div></div>
        <form action={announceAction.bind(null, id)}>
          <div className="drafts">
            {drafts.map((d) => (
              <div key={d.key} className={`panel draft${d.email ? "" : " noaddr"}`}>
                <input type="hidden" name="key" value={d.key} />
                <div className="ph2">
                  <label className="inc"><input type="checkbox" name={`inc:${d.key}`} defaultChecked={d.kind === "platforma" || !!d.email} /> <h3>{d.label}</h3></label>
                  <div className="r">{d.email ? null : <span className="tag warn">{t("fără adresă", "no address")}</span>}</div>
                </div>
                <label className="fld"><span>{t("Către", "To")}{d.kind === "parteneri" ? t(" (mai multe, cu virgulă)", " (several, comma-separated)") : ""}</span><input className="ctl" name={`to:${d.key}`} defaultValue={d.email ?? ""} placeholder={d.kind === "platforma" ? t("adresa contactului de la platformă", "the platform contact's address") : "email"} /></label>
                <label className="fld"><span>{t("Subiect", "Subject")}</span><input className="ctl" name={`subj:${d.key}`} defaultValue={d.subject} /></label>
                <label className="fld"><span>{t("Mesaj", "Message")}</span><textarea className="ctl" name={`body:${d.key}`} rows={7} defaultValue={d.body} /></label>
                {d.kind === "platforma" ? (
                  <details className="integ">
                    <summary>{t("Rapoarte automate (opțional)", "Automatic reports (optional)")}</summary>
                    <label className="fld"><span>{t("Link public de raport", "Public report link")}</span><input className="ctl" name={`link:${d.key}`} defaultValue={d.integration?.link ?? ""} placeholder={t("https://… (îl citim ca pe un raport)", "https://… (we read it like a report)")} /></label>
                    <label className="fld"><span>{t("Cheie API", "API key")}{d.integration?.cheie ? t(` (salvată: ${d.integration.cheie})`, ` (saved: ${d.integration.cheie})`) : ""}</span><input className="ctl" name={`cheie:${d.key}`} placeholder={t("păstrăm doar ultimele 4 caractere", "we only keep the last 4 characters")} autoComplete="off" /></label>
                  </details>
                ) : null}
              </div>
            ))}
          </div>
          <div className="send">
            <span className="sub">{t("Mesajele fără adresă se sar; adresele introduse se salvează pentru eveniment.", "Messages without an address are skipped; addresses you enter are saved for the event.")}</span>
            <button className="btn">{t("Pregătește mesajele bifate", "Prepare the ticked messages")}</button>
          </div>
        </form>

        {sent.length ? (
          <div className="panel" id="trimise" style={{ marginTop: 16 }}>
            <div className="ph2"><h3>{t("Mesaje pregătite", "Prepared messages")}</h3><div className="r"><span className="sub">{sent.length}</span></div></div>
            {sent.slice(0, 12).map((m) => {
              const to = JSON.parse(m.recipients) as { nume: string; email: string }[];
              return (
                <div key={m.id} className="sentl">
                  <b>{m.subject}</b>
                  <span className="sub">{to.map((r) => `${r.nume} <${r.email}>`).join(", ")} · {dateRo(m.created_at)}</span>
                  <a className="btn ghost sm" href={mailto(to.map((r) => r.email), m.subject, m.body)}>{t("Deschide în email", "Open in email")}</a>
                </div>
              );
            })}
          </div>
        ) : null}
      </div>
    </>
  );
}
