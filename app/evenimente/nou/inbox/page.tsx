import Link from "next/link";
import "../../../styles/pages/anunta.css";
import { Header } from "@/components/Header";
import { requireUser } from "@/server/session";
import { emailDrafts } from "@/server/intake-draft";
import { dateRo } from "@/components/format";
import { t } from "@/i18n";
import { inboxAction } from "./actions";

export const dynamic = "force-dynamic";

// Ciornă dintr-un email: organizatorul lipește emailul primit (de la sală, agent, artist) și îl citim cu același
// cititor ca formularul. Fiecare ciornă păstrează textul din care a pornit.
export default async function Inbox({ searchParams }: { searchParams: Promise<{ creat?: string; eroare?: string }> }) {
  const sp = await searchParams;
  const user = await requireUser();
  const drafts = emailDrafts(user.id);
  return (
    <>
      <Header />
      <div className="wrap pg-inbox">
        <div className="ph">
          <div>
            <h1>{t("Eveniment dintr-un email", "Event from an email")}</h1>
            <p>{t("Lipește emailul despre un eveniment nou (de la sală, de la agent, de la artist). Îl citim și îți facem ciorna.", "Paste the email about a new event (from the venue, the agent, the artist). We read it and make you a draft.")}</p>
          </div>
          <div><Link className="btn ghost" href="/evenimente/nou">{t("Formularul complet", "Full form")}</Link></div>
        </div>
        {sp.creat ? <div className="alert ok" style={{ marginBottom: 16 }}><b>{t("Ciornă creată.", "Draft created.")}</b> <Link href={`/evenimente/${sp.creat}/anunta`}>{t("Anunță platformele", "Notify the platforms")}</Link></div> : null}
        {sp.eroare ? <div className="alert" style={{ marginBottom: 16 }}><b>{t("Nu am putut crea ciorna.", "Couldn't create the draft.")}</b> {sp.eroare}</div> : null}
        <form action={inboxAction} className="panel">
          <div className="ph2"><h3>{t("Emailul", "The email")}</h3><div className="r"><span className="sub">{t("cu subiect, ca să găsim numele evenimentului", "with the subject line, so we find the event name")}</span></div></div>
          <textarea className="in" name="text" rows={9} aria-label={t("Emailul, cu subiect", "The email, with subject")} placeholder={t("Subject: Concert Trio Nord, 14 martie 2027\n\nBună, confirmăm sala pentru 14 martie 2027, ora 20:00, 850 locuri. Bilete 120 lei și 180 lei, pe iaBilet.", "Subject: Trio Nord concert, 14 March 2027\n\nHi, we confirm the venue for 14 March 2027, 20:00, 850 seats. Tickets 120 lei and 180 lei, on iaBilet.")} />
          <div className="acts"><span className="sub">{t("Fiecare ciornă păstrează textul din care a pornit. Ce nu găsim în email completezi tu.", "Each draft keeps the text it came from. Whatever isn't in the email, you fill in.")}</span><button className="btn">{t("Creează ciorna", "Create draft")}</button></div>
        </form>
        {drafts.length ? (
          <div className="panel" style={{ marginTop: 16 }}>
            <div className="ph2"><h3>{t("Ciorne din email", "Drafts from email")}</h3><div className="r"><span className="tag">{drafts.length}</span></div></div>
            {drafts.map((d) => (
              <div key={d.id} className="sentl"><b><Link href={`/evenimente/${d.id}/tablou`}>{d.name}</Link></b><span className="sub">{t(`eveniment pe ${dateRo(d.starts_at)} · creat ${dateRo(d.at)}`, `event on ${dateRo(d.starts_at)} · created ${dateRo(d.at)}`)}</span><Link className="tag" href={`/evenimente/${d.id}/anunta`}>{t("anunță", "notify")}</Link></div>
            ))}
          </div>
        ) : null}
      </div>
    </>
  );
}
