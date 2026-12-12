import Link from "next/link";
import { headers } from "next/headers";
import "../../../styles/pages/marketing.css";
import { Header } from "@/components/Header";
import { requireEvent, pill } from "@/server/events";
import { requireUser } from "@/server/session";
import { eventChannels } from "@/server/channels";
import { applyFilters, audience, getImport, importsOf, profiles, segments, type Filters } from "@/server/marketing";
import { today } from "@/server/legal/rules";
import { dayMonth, lei } from "@/components/format";
import { Attribution, Campaigns, ImportPreview, Links, type SegOption } from "../../../marketing/parts";
import { addContactAction, uploadAudienceAction } from "../../../marketing/actions";

export const dynamic = "force-dynamic";

// Marketing pentru un eveniment: cine a cumpărat (din toate platformele, unit pe email), de unde au venit vânzările,
// linkuri de tracking pentru fiecare postare, newsletter către segmente și importul exporturilor de cumpărători.
export default async function MarketingEveniment({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ import?: string; importat?: string; trimis?: string; eroare?: string }> }) {
  const { id } = await params;
  const sp = await searchParams;
  const event = await requireEvent(id);
  const user = await requireUser();
  const now = today();
  const back = `/evenimente/${id}/marketing`;
  const h = await headers();
  const origin = `${h.get("x-forwarded-proto") ?? "http"}://${h.get("host") ?? "localhost"}`;
  const au = audience(user.id, id);
  const channels = eventChannels(event, user.id);
  const pname = (pid: string) => channels.find((c) => c.id === pid)?.name ?? pid;
  const imp = sp.import ? getImport(Number(sp.import), user.id) : undefined;
  const all = profiles(user.id);
  const size = (f: Filters) => { const ps = applyFilters(all, f, now); return { size: ps.length, consent: ps.filter((p) => p.consent).length }; };
  const options: SegOption[] = [
    { value: "", label: `Cumpărătorii ${event.name}`, ...size({ eveniment: id }) },
    { value: "fara", label: `Publicul tău fără bilet la ${event.name}`, ...size({ faraEveniment: id }) },
    { value: "toti", label: "Tot publicul", ...size({}) },
    ...segments(user.id).map((s) => ({ value: String(s.id), label: s.name, ...size(s.filters) })),
  ];
  const sample = all.find((p) => p.events.includes(id) && p.consent)?.first_name ?? null;
  const target = `https://bilete.example/${id}`;
  const dmax = Math.max(1, ...au.perDay.map((d) => d.n));

  return (
    <>
      <Header event={pill(event)} active="marketing" />
      <div className="wrap pg-mk">
        <div className="ph">
          <div>
            <h1>Marketing</h1>
            <p>Cine a cumpărat la {event.name} de pe toate platformele, de unde au venit vânzările și cui poți scrie. <Link href="/marketing" style={{ color: "var(--accent)" }}>Tot publicul tău, segmente și pixeli →</Link></p>
          </div>
        </div>
        {sp.eroare ? <p className="tag bad" style={{ marginBottom: 12 }}>{sp.eroare}</p> : null}
        {sp.importat ? <p className="ok-line">Import: {sp.importat}.</p> : null}
        {sp.trimis ? <p className="ok-line">Campanie: {sp.trimis}.</p> : null}

        <div className="kpis">
          <div className="kpi"><span>Cumpărători unici</span><b>{lei(au.contacts)}</b><em>{lei(au.orders)} comenzi, unite pe email</em></div>
          <div className="kpi"><span>Le poți scrie</span><b>{lei(au.consent)}</b><em>{au.contacts ? Math.round((au.consent / au.contacts) * 100) : 0}% au dat consimțământ</em></div>
          <div className="kpi"><span>Pe mai multe platforme</span><b>{lei(au.multiPlatform)}</b><em>aceiași oameni, numărați o dată</em></div>
          <div className="kpi"><span>Revin</span><b>{lei(au.returning)}</b><em>au mai fost la evenimentele tale</em></div>
          <div className="kpi"><span>Venit pe cumpărător</span><b>{lei(Math.round(au.avgSpend))}<small>lei</small></b><em>din comenzile importate</em></div>
        </div>

        <div className="g2">
          <Attribution owner={user.id} eventId={id} back={back} />
          <section className="panel">
            <div className="ph2"><h3>Publicul</h3></div>
            {au.perDay.length > 1 ? (
              <svg className="days" viewBox={`0 0 ${au.perDay.length * 10} 100`} preserveAspectRatio="none" role="img" aria-label="Comenzi pe zile">
                {au.perDay.map((d, i) => <rect key={d.day} x={i * 10 + 1} y={100 - (d.n / dmax) * 96} width="8" height={(d.n / dmax) * 96} fill="var(--accent)" opacity=".8"><title>{`${dayMonth(d.day)}: ${d.n} comenzi`}</title></rect>)}
              </svg>
            ) : null}
            <table className="dt" style={{ marginTop: 10 }}>
              <thead><tr><th className="l">Platformă</th><th>Cumpărători</th></tr></thead>
              <tbody>{au.byPlatform.map((p) => <tr key={p.id}><td className="l">{pname(p.id)}</td><td>{lei(p.n)}</td></tr>)}</tbody>
            </table>
            {au.cities.length ? (
              <table className="dt" style={{ marginTop: 10 }}>
                <thead><tr><th className="l">Oraș</th><th>Cumpărători</th></tr></thead>
                <tbody>{au.cities.map((c) => <tr key={c.city}><td className="l">{c.city}</td><td>{lei(c.n)}</td></tr>)}</tbody>
              </table>
            ) : null}
          </section>
        </div>

        <Links owner={user.id} eventId={id} back={back} origin={origin} defaultTarget={target} />
        <Campaigns owner={user.id} eventId={id} eventName={event.name} back={back} options={options} sample={sample} defaultTarget={target} now={now} />

        <section className="panel" id="import">
          <div className="ph2"><h3>Importă cumpărători</h3><div className="r"><span className="sub">exportul de comenzi din orice platformă: CSV sau XLSX</span></div></div>
          {imp && imp.status === "previzualizare" ? <ImportPreview imp={imp} back={back} /> : (
            <form action={uploadAudienceAction} className="row" style={{ alignItems: "flex-end" }}>
              <input type="hidden" name="back" value={back} />
              <input type="hidden" name="event" value={id} />
              <label className="f">De pe platforma<select name="platform">{channels.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}<option value="">altă sursă</option></select></label>
              <label className="f">Fișier<input type="file" name="file" accept=".csv,.xlsx,.txt" required /></label>
              <button className="btn">Încarcă</button>
            </form>
          )}
          {importsOf(id, user.id).length ? (
            <table className="dt" style={{ marginTop: 12 }}>
              <thead><tr><th className="l">Fișier</th><th className="l">Platformă</th><th className="l">Rezultat</th></tr></thead>
              <tbody>
                {importsOf(id, user.id).map((i) => {
                  const r = i.result ? (JSON.parse(i.result) as { noi: number; existente: number; comenzi: number; faraConsimtamant: number }) : null;
                  return <tr key={i.id}><td className="l">{i.file_name}<span className="sub2">{dayMonth(i.created_at)}</span></td><td className="l">{i.platform_id ? pname(i.platform_id) : "—"}</td><td className="l">{r ? `${r.noi} noi · ${r.existente} unite · ${r.comenzi} comenzi · ${r.faraConsimtamant} fără consimțământ` : ""}</td></tr>;
                })}
              </tbody>
            </table>
          ) : null}
          <details style={{ marginTop: 12 }}>
            <summary className="sub" style={{ cursor: "pointer" }}>Adaugă un contact de mână (vânzare la intrare, invitat, abonat din site)</summary>
            <form action={addContactAction} className="row" style={{ alignItems: "flex-end", marginTop: 10 }}>
              <input type="hidden" name="back" value={back} />
              <input type="hidden" name="event" value={id} />
              <label className="f">Email<input type="email" name="email" required className="w180" /></label>
              <label className="f">Prenume<input type="text" name="prenume" className="w120" /></label>
              <label className="f">Nume<input type="text" name="nume" className="w120" /></label>
              <label className="f">Oraș<input type="text" name="oras" className="w120" /></label>
              <label className="chk" style={{ display: "inline-flex", gap: 6, alignItems: "center", fontSize: 13 }}><input type="checkbox" name="consent" /> are consimțământ pentru marketing</label>
              <button className="btn ghost">Adaugă</button>
            </form>
          </details>
        </section>
      </div>
    </>
  );
}
