import Link from "next/link";
import "../../../styles/pages/anunta.css";
import { Header } from "@/components/Header";
import { requireUser } from "@/server/session";
import { requireEvent, pill } from "@/server/events";
import { announceDrafts } from "@/server/announce";
import { messagesOf } from "@/server/channels";
import { dateRo } from "@/components/format";
import { announceAction } from "./actions";
import { Lansare } from "./Lansare";
import { today } from "@/server/legal/rules";

export const dynamic = "force-dynamic";

// După crearea evenimentului: anunță platformele, contabilul, sala și partenerii dintr-un singur ecran.
export default async function Anunta({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ trimise?: string; fara?: string; eroare?: string; ok?: string }> }) {
  const { id } = await params;
  const sp = await searchParams;
  const user = await requireUser();
  const event = await requireEvent(id);
  const drafts = announceDrafts(event, user);
  const sent = messagesOf(id).filter((m) => m.kind === "anunt_eveniment");

  return (
    <>
      <Header event={pill(event)} active="anunta" />
      <div className="wrap pg-anunta">
        <div className="ph">
          <div>
            <h1>Lansare</h1>
            <p>Pune evenimentul live pe toate canalele: verifici ce lipsește, scrii prezentarea o dată, anunți pe toată lumea dintr-un buton și urmărești fiecare canal până se vând bilete.</p>
          </div>
          <div><Link className="btn ghost" href={`/evenimente/${id}/tablou`}>Sari peste, mergi la tablou</Link></div>
        </div>
        {sp.trimise ? <p className="tag ok" style={{ marginBottom: 12 }}>Trimise {sp.trimise} mesaje (simulare){sp.fara ? ` · fără adresă: ${sp.fara}` : ""}</p> : null}
        {sp.eroare ? <p className="tag bad" style={{ marginBottom: 12 }}>{sp.eroare}</p> : null}
        {sp.ok ? <p className="tag ok" style={{ marginBottom: 12 }}>{sp.ok}</p> : null}

        <Lansare event={event} userId={user.id} now={today()} />

        <div className="ph2" style={{ margin: "22px 0 10px" }}><h3>Anunță pe toată lumea</h3><div className="r"><span className="sub">mesajele sunt gata scrise; pleacă toate cu un singur buton, de la HubStage, în numele tău</span></div></div>
        <form action={announceAction.bind(null, id)}>
          <div className="drafts">
            {drafts.map((d) => (
              <div key={d.key} className={`panel draft${d.email ? "" : " noaddr"}`}>
                <input type="hidden" name="key" value={d.key} />
                <div className="ph2">
                  <label className="inc"><input type="checkbox" name={`inc:${d.key}`} defaultChecked={d.kind === "platforma" || !!d.email} /> <h3>{d.label}</h3></label>
                  <div className="r">{d.email ? <span className="tag ok">are adresă</span> : <span className="tag warn">fără adresă</span>}</div>
                </div>
                <label className="fl">Către{d.kind === "parteneri" ? " (mai multe, cu virgulă)" : ""}<input className="in" name={`to:${d.key}`} defaultValue={d.email ?? ""} placeholder={d.kind === "platforma" ? "adresa contactului de la platformă" : "email"} /></label>
                <label className="fl">Subiect<input className="in" name={`subj:${d.key}`} defaultValue={d.subject} /></label>
                <label className="fl">Mesaj<textarea className="in" name={`body:${d.key}`} rows={7} defaultValue={d.body} /></label>
                {d.kind === "platforma" ? (
                  <details className="integ">
                    <summary>Integrare (opțional): link public de raport sau cheie API</summary>
                    <label className="fl">Link public de raport<input className="in" name={`link:${d.key}`} defaultValue={d.integration?.link ?? ""} placeholder="https://… (îl citim ca pe un raport)" /></label>
                    <label className="fl">Cheie API{d.integration?.cheie ? ` (salvată: ${d.integration.cheie})` : ""}<input className="in" name={`cheie:${d.key}`} placeholder="o păstrăm doar ca semn că există; în demo nu apelăm platforma" autoComplete="off" /></label>
                  </details>
                ) : null}
              </div>
            ))}
          </div>
          <div className="send">
            <span className="sub">Mesajele fără adresă rămân nebifate sau se sar; adresele introduse se salvează pentru eveniment.</span>
            <button className="btn">Trimite toate mesajele bifate</button>
          </div>
        </form>

        {sent.length ? (
          <div className="panel" style={{ marginTop: 16 }}>
            <div className="ph2"><h3>Trimise</h3><div className="r"><span className="tag">{sent.length}</span></div></div>
            {sent.slice(0, 12).map((m) => {
              const to = JSON.parse(m.recipients) as { nume: string; email: string }[];
              return <div key={m.id} className="sentl"><b>{m.subject}</b><span className="sub">{to.map((r) => `${r.nume} <${r.email}>`).join(", ")} · {dateRo(m.created_at)}</span><span className="tag ok">{m.simulated ? "trimis (simulare)" : "trimis"}</span></div>;
            })}
          </div>
        ) : null}
      </div>
    </>
  );
}
