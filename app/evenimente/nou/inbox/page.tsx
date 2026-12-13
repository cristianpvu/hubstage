import Link from "next/link";
import "../../../styles/pages/anunta.css";
import { Header } from "@/components/Header";
import { requireUser } from "@/server/session";
import { intakeAddress } from "@/server/public-link";
import { emailDrafts } from "@/server/intake-draft";
import { dateRo } from "@/components/format";
import { inboxAction } from "./actions";

export const dynamic = "force-dynamic";

// Adresa de evenimente a organizatorului. În producție, un email redirecționat aici creează ciorna; în demo emailul
// se lipește în pagina asta și trece prin același cititor (fără să plece sau să vină ceva din afară).
export default async function Inbox({ searchParams }: { searchParams: Promise<{ creat?: string; eroare?: string }> }) {
  const sp = await searchParams;
  const user = await requireUser();
  const addr = intakeAddress(user.id);
  const drafts = emailDrafts(user.id);
  return (
    <>
      <Header />
      <div className="wrap pg-inbox">
        <div className="ph">
          <div>
            <h1>Adresa ta de evenimente</h1>
            <p>Redirecționează aici orice email despre un eveniment nou (de la sală, de la agent, de la artist). Îl citim și îți facem ciorna.</p>
          </div>
          <div><Link className="btn ghost" href="/evenimente/nou">Formularul complet</Link></div>
        </div>
        <div className="panel">
          <div className="ph2"><h3>Adresa</h3><div className="r"><span className="tag">demo: emailurile nu pleacă și nu vin din afară</span></div></div>
          <div className="addr">{addr}</div>
          <p className="sub">Doar emailurile redirecționate de tine pe adresa asta creează ciorne; fiecare ciornă păstrează textul din care a pornit.</p>
        </div>
        {sp.creat ? <p className="tag ok" style={{ margin: "12px 0" }}>Ciornă creată. <Link href={`/evenimente/${sp.creat}/anunta`}>Anunță platformele →</Link></p> : null}
        {sp.eroare ? <p className="tag bad" style={{ margin: "12px 0" }}>{sp.eroare}</p> : null}
        <form action={inboxAction} className="panel" style={{ marginTop: 16 }}>
          <div className="ph2"><h3>Simulează un email redirecționat</h3></div>
          <label className="fl">Emailul, cu subiect<textarea className="in" name="text" rows={9} placeholder={"From: sala@exemplu.example\nSubject: Concert Trio Nord, 14 martie 2027\n\nBună, confirmăm sala pentru 14 martie 2027, ora 20:00, 850 locuri. Bilete 120 lei și 180 lei, pe iaBilet."} /></label>
          <div style={{ display: "flex", justifyContent: "flex-end", marginTop: 10 }}><button className="btn">Creează ciorna</button></div>
        </form>
        {drafts.length ? (
          <div className="panel" style={{ marginTop: 16 }}>
            <div className="ph2"><h3>Ciorne din email</h3><div className="r"><span className="tag">{drafts.length}</span></div></div>
            {drafts.map((d) => (
              <div key={d.id} className="sentl"><b><Link href={`/evenimente/${d.id}/tablou`}>{d.name}</Link></b><span className="sub">eveniment pe {dateRo(d.starts_at)} · primit {dateRo(d.at)}</span><Link className="tag" href={`/evenimente/${d.id}/anunta`}>anunță</Link></div>
            ))}
          </div>
        ) : null}
      </div>
    </>
  );
}
