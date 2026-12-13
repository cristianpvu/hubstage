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
import { t } from "@/i18n";
import { unit } from "@/money";
import { metaOf } from "@/server/calc/sales";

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
    { value: "", label: t(`Cumpărătorii ${event.name}`, `${event.name} buyers`), ...size({ eveniment: id }) },
    { value: "fara", label: t(`Publicul tău fără bilet la ${event.name}`, `Your audience without a ticket for ${event.name}`), ...size({ faraEveniment: id }) },
    { value: "toti", label: t("Tot publicul", "Whole audience"), ...size({}) },
    ...segments(user.id).map((s) => ({ value: String(s.id), label: s.name, ...size(s.filters) })),
  ];
  const sample = all.find((p) => p.events.includes(id) && p.consent)?.first_name ?? null;
  // Linkul implicit: pagina de bilete a primului canal live (din Lansare); altfel câmpul rămâne gol.
  const target = Object.values((metaOf(event) as { publicare?: { canale?: Record<string, { status?: string; url?: string }> } }).publicare?.canale ?? {}).find((c) => c.status === "live" && c.url)?.url;
  const dmax = Math.max(1, ...au.perDay.map((d) => d.n));

  return (
    <>
      <Header event={pill(event)} active="marketing" />
      <div className="wrap pg-mk">
        <div className="ph">
          <div>
            <h1>Marketing</h1>
            <p>{t(`Cine a cumpărat la ${event.name} de pe toate platformele, de unde au venit vânzările și cui poți scrie.`, `Who bought for ${event.name} on every platform, where sales came from and who you can email.`)} <Link href="/marketing" className="lnk">{t("Tot publicul tău, segmente și pixeli", "Your whole audience, segments and pixels")}</Link></p>
          </div>
        </div>
        {sp.eroare ? <div className="alert"><b>{t("Atenție", "Heads up")}</b>{sp.eroare}</div> : null}
        {sp.importat ? <div className="alert ok"><b>Import</b>{sp.importat}</div> : null}
        {sp.trimis ? <div className="alert ok"><b>{t("Campanie", "Campaign")}</b>{sp.trimis}</div> : null}

        <div className="kpis">
          <div className="kpi"><span>{t("Cumpărători unici", "Unique buyers")}</span><b>{lei(au.contacts)}</b><em>{t(`${lei(au.orders)} comenzi, unite pe email`, `${lei(au.orders)} orders, matched by email`)}</em></div>
          <div className="kpi"><span>{t("Le poți scrie", "You can email")}</span><b>{lei(au.consent)}</b><em>{au.contacts ? Math.round((au.consent / au.contacts) * 100) : 0}% {t("au dat consimțământ", "gave consent")}</em></div>
          <div className="kpi"><span>{t("Pe mai multe platforme", "On several platforms")}</span><b>{lei(au.multiPlatform)}</b><em>{t("aceiași oameni, numărați o dată", "same people, counted once")}</em></div>
          <div className="kpi"><span>{t("Revin", "Returning")}</span><b>{lei(au.returning)}</b><em>{t("au mai fost la evenimentele tale", "have been to your events before")}</em></div>
          <div className="kpi"><span>{t("Venit pe cumpărător", "Revenue per buyer")}</span><b>{lei(Math.round(au.avgSpend))}<small>{unit("RON")}</small></b><em>{t("din comenzile importate", "from imported orders")}</em></div>
        </div>

        <div className="g2">
          <Attribution owner={user.id} eventId={id} back={back} />
          <section className="panel">
            <div className="ph2"><h3>{t("Publicul", "Audience")}</h3></div>
            {au.perDay.length > 1 ? (
              <svg className="days" viewBox={`0 0 ${au.perDay.length * 10} 100`} preserveAspectRatio="none" role="img" aria-label={t("Comenzi pe zile", "Orders per day")}>
                {au.perDay.map((d, i) => <rect key={d.day} x={i * 10 + 1} y={100 - (d.n / dmax) * 96} width="8" height={(d.n / dmax) * 96} fill="var(--accent)" opacity=".8"><title>{`${dayMonth(d.day)}: ${d.n} ${t("comenzi", "orders")}`}</title></rect>)}
              </svg>
            ) : null}
            {!au.byPlatform.length ? <p className="sub">{t("Încă nu ai importat cumpărători. Importă exportul de comenzi de pe platforme, mai jos.", "No buyers imported yet. Import the order export from your platforms below.")}</p> : null}
            {au.byPlatform.length ? <table className="dt" style={{ marginTop: 10 }}>
              <thead><tr><th className="l">{t("Platformă", "Platform")}</th><th>{t("Cumpărători", "Buyers")}</th></tr></thead>
              <tbody>{au.byPlatform.map((p) => <tr key={p.id}><td className="l">{pname(p.id)}</td><td>{lei(p.n)}</td></tr>)}</tbody>
            </table> : null}
            {au.cities.length ? (
              <table className="dt" style={{ marginTop: 10 }}>
                <thead><tr><th className="l">{t("Oraș", "City")}</th><th>{t("Cumpărători", "Buyers")}</th></tr></thead>
                <tbody>{au.cities.map((c) => <tr key={c.city}><td className="l">{c.city}</td><td>{lei(c.n)}</td></tr>)}</tbody>
              </table>
            ) : null}
          </section>
        </div>

        <Links owner={user.id} eventId={id} back={back} origin={origin} defaultTarget={target} />
        <Campaigns owner={user.id} eventId={id} eventName={event.name} back={back} options={options} sample={sample} defaultTarget={target} now={now} />

        <section className="panel" id="import">
          <div className="ph2"><h3>{t("Importă cumpărători", "Import buyers")}</h3><div className="r"><span className="sub">{t("exportul de comenzi din orice platformă: CSV sau XLSX", "the order export from any platform: CSV or XLSX")}</span></div></div>
          {imp && imp.status === "previzualizare" ? <ImportPreview imp={imp} back={back} /> : (
            <form action={uploadAudienceAction} className="row" style={{ alignItems: "flex-end" }}>
              <input type="hidden" name="back" value={back} />
              <input type="hidden" name="event" value={id} />
              <label className="f">{t("De pe platforma", "From platform")}<select name="platform">{channels.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}<option value="">{t("altă sursă", "other source")}</option></select></label>
              <label className="filebtn"><input type="file" name="file" accept=".csv,.xlsx,.txt" required /><span className="btn ghost">{t("Alege fișierul", "Choose file")}</span><em>CSV / XLSX</em></label>
              <button className="btn">{t("Încarcă", "Upload")}</button>
            </form>
          )}
          {importsOf(id, user.id).length ? (
            <table className="dt" style={{ marginTop: 12 }}>
              <thead><tr><th className="l">{t("Fișier", "File")}</th><th className="l">{t("Platformă", "Platform")}</th><th className="l">{t("Rezultat", "Result")}</th></tr></thead>
              <tbody>
                {importsOf(id, user.id).map((i) => {
                  const r = i.result ? (JSON.parse(i.result) as { noi: number; existente: number; comenzi: number; faraConsimtamant: number }) : null;
                  return <tr key={i.id}><td className="l">{i.file_name}<span className="sub2">{dayMonth(i.created_at)}</span></td><td className="l">{i.platform_id ? pname(i.platform_id) : "—"}</td><td className="l">{r ? t(`${r.noi} noi · ${r.existente} unite · ${r.comenzi} comenzi · ${r.faraConsimtamant} fără consimțământ`, `${r.noi} new · ${r.existente} matched · ${r.comenzi} orders · ${r.faraConsimtamant} without consent`) : ""}</td></tr>;
                })}
              </tbody>
            </table>
          ) : null}
          <details style={{ marginTop: 12 }}>
            <summary className="sub" style={{ cursor: "pointer" }}>{t("Adaugă un contact de mână (vânzare la intrare, invitat, abonat din site)", "Add a contact by hand (door sale, guest, website subscriber)")}</summary>
            <form action={addContactAction} className="row" style={{ alignItems: "flex-end", marginTop: 10 }}>
              <input type="hidden" name="back" value={back} />
              <input type="hidden" name="event" value={id} />
              <label className="f">Email<input type="email" name="email" required className="w180" /></label>
              <label className="f">{t("Prenume", "First name")}<input type="text" name="prenume" className="w120" /></label>
              <label className="f">{t("Nume", "Last name")}<input type="text" name="nume" className="w120" /></label>
              <label className="f">{t("Oraș", "City")}<input type="text" name="oras" className="w120" /></label>
              <label className="chk" style={{ display: "inline-flex", gap: 6, alignItems: "center", fontSize: 13 }}><input type="checkbox" name="consent" /> {t("are consimțământ pentru marketing", "has given marketing consent")}</label>
              <button className="btn ghost">{t("Adaugă", "Add")}</button>
            </form>
          </details>
        </section>
      </div>
    </>
  );
}
