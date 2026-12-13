import Link from "next/link";
import { headers } from "next/headers";
import "../styles/pages/marketing.css";
import { Header } from "@/components/Header";
import { requireUser } from "@/server/session";
import { listEvents } from "@/server/events";
import { catalog } from "@/server/channels";
import { PIXEL_LABEL, pixelLabel, applyFilters, audience, describe, filtersFrom, pixelsOf, profiles, segments, snippet, type Pixels } from "@/server/marketing";
import { today } from "@/server/legal/rules";
import { dayMonth, lei } from "@/components/format";
import { unit } from "@/money";
import { t } from "@/i18n";
import { Attribution, Campaigns, Links, mask, type SegOption } from "./parts";
import { deleteSegmentAction, pixelsAction, saveSegmentAction } from "./actions";

export const dynamic = "force-dynamic";

// Marketing la nivelul organizatorului: tot publicul (din toate evenimentele și platformele), segmente cu mărimea în
// timp real, pixelii configurați o singură dată pentru toate platformele, atribuirea și campaniile pe toate evenimentele.
const F = ["eveniment", "faraEveniment", "platforma", "oras", "categorie", "sursa", "minCheltuit", "minEvenimente", "ultimeleZile", "consimtamant"] as const;

export default async function Marketing({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const user = await requireUser();
  const now = today();
  const back = "/marketing";
  const h = await headers();
  const origin = `${h.get("x-forwarded-proto") ?? "http"}://${h.get("host") ?? "localhost"}`;
  const events = listEvents(user.id);
  const ename = (id: string) => events.find((e) => e.id === id)?.name ?? id;
  const plats = catalog(user.id);
  const all = profiles(user.id);
  const au = audience(user.id);
  const f = filtersFrom((k) => sp[k]);
  const hit = applyFilters(all, f, now);
  const hitConsent = hit.filter((p) => p.consent).length;
  const active = F.some((k) => sp[k]);
  const segs = segments(user.id);
  const size = (x: typeof f) => { const ps = applyFilters(all, x, now); return { size: ps.length, consent: ps.filter((p) => p.consent).length }; };
  const options: SegOption[] = [
    ...(active ? [{ value: "", label: `${t("Filtrul de mai sus", "The filter above")}: ${describe(f, ename)}`, ...size(f) }] : []),
    { value: "toti", label: t("Tot publicul", "Whole audience"), ...size({}) },
    ...segs.map((s) => ({ value: String(s.id), label: s.name, ...size(s.filters) })),
  ];
  const px = pixelsOf(user.id);
  const code = snippet(px);
  const cities = [...new Set(all.map((p) => p.city).filter((c): c is string => !!c))].sort();
  const sources = [...new Set(all.flatMap((p) => p.sources))].sort();

  return (
    <>
      <Header active="marketing" />
      <div className="wrap pg-mk">
        <div className="ph">
          <div>
            <h1>Marketing</h1>
            <p>{t("Tot publicul tău, din toate evenimentele și platformele, într-un singur loc: îl segmentezi, îi scrii, vezi ce reclamă vinde.", "Your whole audience, from every event and platform, in one place: segment it, write to it, see which ads sell.")}</p>
          </div>
        </div>
        {sp.eroare ? <div className="alert"><b>{t("Atenție", "Heads up")}</b>{sp.eroare}</div> : null}
        {sp.trimis ? <div className="alert ok"><b>{t("Campanie", "Campaign")}</b>{sp.trimis}</div> : null}
        {sp.pixeli ? <div className="alert ok"><b>{t("Salvat", "Saved")}</b>{t("Pixelii au fost salvați.", "Pixels saved.")}</div> : null}

        <div className="kpis">
          <div className="kpi"><span>{t("Oameni în public", "People in your audience")}</span><b>{lei(au.contacts)}</b><em>{t(`din ${lei(au.orders)} comenzi`, `from ${lei(au.orders)} orders`)}</em></div>
          <div className="kpi"><span>{t("Le poți scrie", "You can email")}</span><b>{lei(au.consent)}</b><em>{au.contacts ? Math.round((au.consent / au.contacts) * 100) : 0}% {t("cu consimțământ", "with consent")}</em></div>
          <div className="kpi"><span>{t("Fani care revin", "Returning fans")}</span><b>{lei(au.returning)}</b><em>{t("la ≥ 2 evenimente", "at ≥ 2 events")}</em></div>
          <div className="kpi"><span>{t("Pe mai multe platforme", "On several platforms")}</span><b>{lei(au.multiPlatform)}</b><em>{t("numărați o singură dată", "counted once")}</em></div>
          <div className="kpi"><span>{t("Venit pe om", "Revenue per person")}</span><b>{lei(Math.round(au.avgSpend))}<small>{unit("RON")}</small></b><em>{t("în toate evenimentele", "across all events")}</em></div>
        </div>

        <section className="panel" id="segmente">
          <div className="ph2"><h3>{t("Segmente", "Segments")}</h3><div className="r"><span className="tag">{lei(hit.length)} {t("oameni", "people")} · {lei(hitConsent)} {t("cu consimțământ", "with consent")}</span></div></div>
          <form method="get" className="row" style={{ alignItems: "flex-end" }}>
            <label className="f">{t("Au cumpărat la", "Bought for")}<select name="eveniment" defaultValue={sp.eveniment ?? ""}><option value="">{t("orice eveniment", "any event")}</option>{events.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}</select></label>
            <label className="f">{t("N-au încă bilet la", "No ticket yet for")}<select name="faraEveniment" defaultValue={sp.faraEveniment ?? ""}><option value="">—</option>{events.filter((e) => e.starts_at.slice(0, 10) >= now).map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}</select></label>
            <label className="f">{t("Platformă", "Platform")}<select name="platforma" defaultValue={sp.platforma ?? ""}><option value="">{t("oricare", "any")}</option>{plats.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
            <label className="f">{t("Oraș", "City")}<select name="oras" defaultValue={sp.oras ?? ""}><option value="">{t("oricare", "any")}</option>{cities.map((c) => <option key={c}>{c}</option>)}</select></label>
            <label className="f">{t("Categorie conține", "Category contains")}<input type="text" name="categorie" defaultValue={sp.categorie ?? ""} placeholder="VIP" className="w80" /></label>
            <label className="f">{t("Sursă", "Source")}<select name="sursa" defaultValue={sp.sursa ?? ""}><option value="">{t("oricare", "any")}</option>{sources.map((s) => <option key={s}>{s}</option>)}</select></label>
            <label className="f">{t("Cheltuit ≥ (lei)", "Spent ≥ (RON)")}<input type="number" name="minCheltuit" defaultValue={sp.minCheltuit ?? ""} className="w80" /></label>
            <label className="f">{t("Evenimente ≥", "Events ≥")}<input type="number" name="minEvenimente" defaultValue={sp.minEvenimente ?? ""} className="w80" /></label>
            <label className="f">{t("Au cumpărat în ultimele (zile)", "Bought in the last (days)")}<input type="number" name="ultimeleZile" defaultValue={sp.ultimeleZile ?? ""} className="w80" /></label>
            <label className="f">{t("Consimțământ", "Consent")}<select name="consimtamant" defaultValue={sp.consimtamant ?? ""}><option value="">{t("toți", "all")}</option><option value="da">{t("da", "yes")}</option><option value="nu">{t("nu", "no")}</option></select></label>
            <button className="btn ghost">{t("Arată", "Show")}</button>
            {active ? <Link href="/marketing#segmente" className="sub">{t("șterge filtrele", "clear filters")}</Link> : null}
          </form>
          <p className="note">{describe(f, ename)}: <b>{lei(hit.length)}</b> {t("oameni, din care", "people, of whom")} <b>{lei(hitConsent)}</b> {t("pot primi newslettere.", "can receive newsletters.")}</p>
          {active ? (
            <form action={saveSegmentAction} className="row" style={{ marginTop: 8 }}>
              <input type="hidden" name="back" value={back} />
              {F.map((k) => (sp[k] ? <input key={k} type="hidden" name={k} value={sp[k]} /> : null))}
              <input type="text" name="name" placeholder={t("Numele segmentului", "Segment name")} className="w260" />
              <button className="btn">{t("Salvează segmentul", "Save segment")}</button>
            </form>
          ) : null}
          <div className="scroll" style={{ marginTop: 12 }}>
            <table className="dt">
              <thead><tr><th className="l">Contact</th><th className="l">{t("Oraș", "City")}</th><th className="l">{t("Evenimente", "Events")}</th><th className="l">{t("Platforme", "Platforms")}</th><th>{t("Cheltuit", "Spent")}</th><th className="l">{t("Ultima comandă", "Last order")}</th><th className="l">{t("Consimțământ", "Consent")}</th></tr></thead>
              <tbody>
                {[...hit].sort((a, b) => b.spend - a.spend).slice(0, 15).map((p) => (
                  <tr key={p.id}>
                    <td className="l">{[p.first_name, p.last_name].filter(Boolean).join(" ") || "—"}<span className="sub2">{mask(p.email)}</span></td>
                    <td className="l">{p.city ?? "—"}</td>
                    <td className="l">{p.events.map(ename).join(", ")}</td>
                    <td className="l">{p.platforms.map((x) => plats.find((q) => q.id === x)?.name ?? x).join(", ")}</td>
                    <td>{lei(Math.round(p.spend))}</td>
                    <td className="l">{p.last ? dayMonth(p.last) : "—"}</td>
                    <td className="l">{p.consent ? <span className="tag ok">{t("da", "yes")}</span> : <span className="tag">{t("nu", "no")}</span>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {segs.length ? (
            <table className="dt" style={{ marginTop: 14 }}>
              <thead><tr><th className="l">{t("Segment salvat", "Saved segment")}</th><th className="l">{t("Reguli", "Rules")}</th><th>{t("Oameni", "People")}</th><th>{t("Cu consimțământ", "With consent")}</th><th /></tr></thead>
              <tbody>
                {segs.map((s) => {
                  const z = size(s.filters);
                  const q = new URLSearchParams(Object.entries(s.filters).filter(([, v]) => v != null && v !== "").map(([k, v]) => [k, String(v)])).toString();
                  return (
                    <tr key={s.id}>
                      <td className="l"><Link href={`/marketing?${q}#segmente`}>{s.name}</Link></td>
                      <td className="l"><span className="sub2">{describe(s.filters, ename)}</span></td>
                      <td>{lei(z.size)}</td><td>{lei(z.consent)}</td>
                      <td>{s.owner_id === user.id ? <form action={deleteSegmentAction.bind(null, s.id)}><input type="hidden" name="back" value={back} /><button className="btn ghost sm">{t("șterge", "delete")}</button></form> : <span className="sub2">{t("comun", "shared")}</span>}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          ) : null}
        </section>

        <Campaigns owner={user.id} back={back} options={options} sample={hit.find((p) => p.consent)?.first_name ?? null} now={now}
          hidden={Object.fromEntries(F.filter((k) => sp[k]).map((k) => [k, sp[k]!]))} />

        <section className="panel" id="pixeli">
          <div className="ph2"><h3>{t("Pixeli și tracking, o singură dată pentru toate platformele", "Pixels and tracking, once for every platform")}</h3></div>
          <div className="g2" style={{ marginBottom: 0 }}>
            <div>
              <form action={pixelsAction} className="map" style={{ gridTemplateColumns: "1fr 1fr" }}>
                <input type="hidden" name="back" value={back} />
                {(Object.keys(PIXEL_LABEL) as (keyof Pixels)[]).map((k) => (
                  <label key={k} className="f">{pixelLabel(k)}<input type="text" name={k} defaultValue={px[k] ?? ""} placeholder={k === "ga4" ? "G-XXXXXXXXXX" : k === "gads" ? "AW-123456789" : k === "meta" ? "123456789012345" : "C1ABCDEF2GHIJK"} /></label>
                ))}
                <div><button className="btn">{t("Salvează", "Save")}</button></div>
              </form>
              <p className="sub" style={{ marginTop: 10 }}>{t("Ce faci cu ele, pe fiecare canal:", "What to do with them on each channel:")}</p>
              <ul className="check">
                {plats.filter((p) => p.kind === "platforma").map((p) => (
                  <li key={p.id}>
                    <span><b>{p.name}</b>: {t("în setările de organizator ale evenimentului (secțiunea de tracking / pixeli), lipește", "in the event's organizer settings (tracking / pixels section), paste")} {Object.keys(px).length ? (Object.keys(px) as (keyof Pixels)[]).map((k) => `${PIXEL_LABEL[k].split(" (")[0]} ${px[k]}`).join(", ") : t("ID-urile de mai sus", "the IDs above")}. {t("Dacă platforma nu are câmp pentru pixel, folosește linkurile de tracking HubStage.", "If the platform has no pixel field, use HubStage tracking links.")}</span>
                  </li>
                ))}
                <li><span><b>{t("Site-ul tău", "Your website")}</b>: {t("pune fragmentul de mai jos în", "put the snippet below in")} &lt;head&gt;.</span></li>
              </ul>
            </div>
            <div>
              {code ? <pre className="code">{code}</pre> : <p className="sub">{t("Adaugă cel puțin un ID ca să generăm fragmentul pentru site.", "Add at least one ID and we'll generate the website snippet.")}</p>}
              <p className="note">{t("Aceleași ID-uri pe toate platformele înseamnă că toate vânzările ajung în același cont GA4 / Meta, iar publicul pentru reclame (retargeting, lookalike) se construiește din toate canalele, nu doar din unul.", "The same IDs on every platform mean all sales land in the same GA4 / Meta account, and ad audiences (retargeting, lookalike) are built from every channel, not just one.")}</p>
            </div>
          </div>
        </section>

        <Attribution owner={user.id} back={back} />
        <Links owner={user.id} back={back} origin={origin} />
      </div>
    </>
  );
}
