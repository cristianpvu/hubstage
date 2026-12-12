import { Header } from "@/components/Header";
import { requireEvent, pill } from "@/server/events";
import { requireUser } from "@/server/session";
import { filingsOf, obligations, type FilingDoc } from "@/server/filings/plan";
import { smtpConfigured } from "@/server/filings/send";
import { organizationOf } from "@/server/company";
import { getDb, json } from "@/server/db";
import { approveAction, planAction, saveOrgAction, uploadAction } from "./actions";

export const dynamic = "force-dynamic";

const STATUS: Record<string, { label: string; tag: string }> = {
  lipsa_date: { label: "lipsesc date", tag: "warn" }, pregatit: { label: "gata de trimis", tag: "ok" }, aprobat: { label: "aprobat", tag: "ok" },
  trimis: { label: "trimis", tag: "ok" }, confirmat: { label: "confirmat", tag: "ok" }, eroare: { label: "eroare", tag: "bad" },
};
const CANAL: Record<string, string> = { email: "email la instituție", contabil: "email la contabil", plata: "plată din contul firmei", portal: "portalul instituției" };
const dateRo = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString("ro-RO", { day: "numeric", month: "long", year: "numeric" }) : "—");

export default async function Depuneri({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ mesaj?: string; eroare?: string }> }) {
  const { id } = await params;
  const { mesaj, eroare } = await searchParams;
  const user = await requireUser();
  const event = await requireEvent(id);
  const org = organizationOf(user.id);
  const filings = filingsOf(id);
  const obl = new Map(obligations().map((o) => [o.id, o]));
  const contacts = new Map((getDb().prepare("SELECT institution_id, page_url, quote FROM institution_contacts WHERE status = 'verificat'").all() as { institution_id: string; page_url: string; quote: string }[]).map((c) => [c.institution_id, c]));
  const ready = filings.filter((f) => f.status === "pregatit").length;

  return (
    <>
      <Header event={pill(event)} active="depuneri" />
      <div className="wrap">
        <div className="ph">
          <div>
            <h1>Depuneri</h1>
            <p>Tot ce trebuie trimis pentru {event.name}: documentele sunt completate din vânzări și din regulile verificate, destinatarii sunt luați de pe paginile oficiale ale instituțiilor. Tu doar aprobi.</p>
          </div>
          <form action={planAction.bind(null, id)}><button className="btn">Pregătește din nou</button></form>
        </div>

        {mesaj ? <div className="panel" style={{ marginBottom: 14 }}><span className="tag ok">gata</span> {mesaj}</div> : null}
        {eroare ? <div className="panel" style={{ marginBottom: 14, borderColor: "var(--bad)" }}><span className="tag bad">atenție</span> {eroare}</div> : null}

        <div className="panel" style={{ marginBottom: 16 }}>
          <h3>Firma organizatoare</h3>
          {org ? (
            <p className="sub" style={{ marginTop: 6 }}>
              <b style={{ color: "var(--t)" }}>{org.denumire}</b> · CUI {org.cui} · {org.adresa} · {org.platitor_tva ? "plătitoare de TVA" : "neplătitoare de TVA"} · semnează: {org.reprezentant ?? "—"} · contabil: {org.email_contabil ?? "—"}
              <span className="sub2"> (din registrul ANAF)</span>
            </p>
          ) : (
            <p className="sub" style={{ marginTop: 6 }}>Spune-ne doar CUI-ul: denumirea, sediul și statutul de TVA le luăm de la ANAF.</p>
          )}
          <form action={saveOrgAction.bind(null, id)} style={{ display: "grid", gridTemplateColumns: "160px 1fr 1fr auto", gap: 8, marginTop: 12 }}>
            <input type="text" name="cui" placeholder="CUI" defaultValue={org?.cui ?? ""} required />
            <input type="text" name="reprezentant" placeholder="Cine semnează (reprezentantul legal)" defaultValue={org?.reprezentant ?? user.name} />
            <input type="text" name="email_contabil" placeholder="Emailul contabilului (pentru TVA)" defaultValue={org?.email_contabil ?? ""} />
            <button className="btn ghost">{org ? "Actualizează" : "Preia de la ANAF"}</button>
          </form>
        </div>

        <p className="sub" style={{ marginBottom: 12 }}>
          {filings.length ? `${filings.length} depuneri, ${ready} gata de trimis.` : "Apasă „Pregătește din nou” ca să generăm depunerile."}
          {smtpConfigured() ? "" : " Serviciul de email nu e configurat încă: aprobarea pregătește tot, iar documentele se pot descărca."}
        </p>

        <div className="stack">
          {filings.map((f) => {
            const o = obl.get(f.obligation);
            const docs = json<FilingDoc[]>(f.documents, []);
            const missing = json<string[]>(f.missing, []);
            const c = f.institution_id ? contacts.get(f.institution_id) : undefined;
            const st = STATUS[f.status] ?? { label: f.status, tag: "warn" };
            return (
              <div key={f.id} className="panel">
                <div style={{ display: "flex", justifyContent: "space-between", gap: 16, alignItems: "flex-start" }}>
                  <div>
                    <h3>{o?.nume ?? f.obligation}{f.period ? ` · ${f.period}` : ""}</h3>
                    <p className="s">
                      {CANAL[f.channel ?? ""] ?? f.channel}{f.recipient ? ` · ${f.recipient}` : ""} · termen: {dateRo(f.due_on)}
                    </p>
                    {c ? <p className="sub2" style={{ marginTop: 4 }}>Adresa e luată de pe <a href={c.page_url} target="_blank" rel="noreferrer" style={{ borderBottom: "1px solid var(--accent)" }}>pagina oficială</a>: „{c.quote.slice(0, 180)}{c.quote.length > 180 ? "…" : ""}”</p> : null}
                  </div>
                  <span className={`tag ${st.tag}`}>{st.label}</span>
                </div>

                {docs.length ? (
                  <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 12 }}>
                    {docs.map((d) => (
                      <a key={d.fisier} className="chip" href={`/api/filings/${id}/${encodeURIComponent(d.fisier)}`} target="_blank" rel="noreferrer">
                        {d.generat ? "PDF" : "încărcat"} · {d.nume.length > 60 ? `${d.nume.slice(0, 60)}…` : d.nume}
                      </a>
                    ))}
                  </div>
                ) : null}

                {missing.length ? (
                  <ul className="sub" style={{ marginTop: 12, paddingLeft: 18 }}>
                    {missing.map((m) => <li key={m} className="gap" style={{ fontSize: 12.5 }}>{m}</li>)}
                  </ul>
                ) : null}

                <div style={{ display: "flex", gap: 10, marginTop: 14, flexWrap: "wrap", alignItems: "center" }}>
                  {f.status === "pregatit" || f.status === "aprobat" || f.status === "eroare" ? (
                    <form action={approveAction.bind(null, id, f.id)}><button className="btn">{f.channel === "plata" ? "Aprobă plata" : "Aprobă și trimite"}</button></form>
                  ) : null}
                  {f.sent_at ? <span className="sub2">trimis {f.sent_at}{f.message_id ? ` · ${f.message_id}` : ""}</span> : null}
                  {f.error ? <span className="gap">{f.error}</span> : null}
                  {f.status !== "trimis" && f.status !== "confirmat" ? (
                    <form action={uploadAction.bind(null, id, f.id)} style={{ display: "flex", gap: 6, alignItems: "center" }}>
                      <select name="name" className="chip" defaultValue="">
                        <option value="" disabled>Încarcă…</option>
                        {(o?.incarcari ?? []).map((u) => <option key={u.id} value={u.nume}>{u.nume.slice(0, 50)}</option>)}
                        {docs.filter((d) => d.generat).map((d) => <option key={d.fisier} value={`${d.nume} (semnat)|||${d.fisier}`}>{`Varianta semnată: ${d.nume.slice(0, 40)}`}</option>)}
                      </select>
                      <input type="file" name="file" accept="application/pdf" style={{ fontSize: 12 }} />
                      <button className="btn ghost">Încarcă</button>
                    </form>
                  ) : null}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </>
  );
}
