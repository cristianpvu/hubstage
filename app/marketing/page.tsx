import Link from "next/link";
import { headers } from "next/headers";
import "../styles/pages/marketing.css";
import { Header } from "@/components/Header";
import { requireUser } from "@/server/session";
import { listEvents } from "@/server/events";
import { catalog } from "@/server/channels";
import { PIXEL_LABEL, applyFilters, audience, describe, filtersFrom, pixelsOf, profiles, segments, snippet, type Pixels } from "@/server/marketing";
import { today } from "@/server/legal/rules";
import { dayMonth, lei } from "@/components/format";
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
  const events = listEvents();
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
    ...(active ? [{ value: "", label: `Filtrul de mai sus: ${describe(f, ename)}`, ...size(f) }] : []),
    { value: "toti", label: "Tot publicul", ...size({}) },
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
            <p>Tot publicul tău, din toate evenimentele și platformele, într-un singur loc: îl segmentezi, îi scrii, vezi ce reclamă vinde.</p>
          </div>
        </div>
        {sp.eroare ? <p className="tag bad" style={{ marginBottom: 12 }}>{sp.eroare}</p> : null}
        {sp.trimis ? <p className="ok-line">Campanie: {sp.trimis}.</p> : null}
        {sp.pixeli ? <p className="ok-line">Pixelii au fost salvați.</p> : null}

        <div className="kpis">
          <div className="kpi"><span>Oameni în public</span><b>{lei(au.contacts)}</b><em>din {lei(au.orders)} comenzi</em></div>
          <div className="kpi"><span>Le poți scrie</span><b>{lei(au.consent)}</b><em>{au.contacts ? Math.round((au.consent / au.contacts) * 100) : 0}% cu consimțământ</em></div>
          <div className="kpi"><span>Fani care revin</span><b>{lei(au.returning)}</b><em>la ≥ 2 evenimente</em></div>
          <div className="kpi"><span>Pe mai multe platforme</span><b>{lei(au.multiPlatform)}</b><em>numărați o singură dată</em></div>
          <div className="kpi"><span>Venit pe om</span><b>{lei(Math.round(au.avgSpend))}<small>lei</small></b><em>în toate evenimentele</em></div>
        </div>

        <section className="panel" id="segmente">
          <div className="ph2"><h3>Segmente</h3><div className="r"><span className="tag">{lei(hit.length)} oameni · {lei(hitConsent)} cu consimțământ</span></div></div>
          <form method="get" className="row" style={{ alignItems: "flex-end" }}>
            <label className="f">Au cumpărat la<select name="eveniment" defaultValue={sp.eveniment ?? ""}><option value="">orice eveniment</option>{events.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}</select></label>
            <label className="f">N-au încă bilet la<select name="faraEveniment" defaultValue={sp.faraEveniment ?? ""}><option value="">—</option>{events.filter((e) => e.starts_at.slice(0, 10) >= now).map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}</select></label>
            <label className="f">Platformă<select name="platforma" defaultValue={sp.platforma ?? ""}><option value="">oricare</option>{plats.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
            <label className="f">Oraș<select name="oras" defaultValue={sp.oras ?? ""}><option value="">oricare</option>{cities.map((c) => <option key={c}>{c}</option>)}</select></label>
            <label className="f">Categorie conține<input type="text" name="categorie" defaultValue={sp.categorie ?? ""} placeholder="VIP" className="w80" /></label>
            <label className="f">Sursă<select name="sursa" defaultValue={sp.sursa ?? ""}><option value="">oricare</option>{sources.map((s) => <option key={s}>{s}</option>)}</select></label>
            <label className="f">Cheltuit ≥ (lei)<input type="number" name="minCheltuit" defaultValue={sp.minCheltuit ?? ""} className="w80" /></label>
            <label className="f">Evenimente ≥<input type="number" name="minEvenimente" defaultValue={sp.minEvenimente ?? ""} className="w80" /></label>
            <label className="f">Au cumpărat în ultimele (zile)<input type="number" name="ultimeleZile" defaultValue={sp.ultimeleZile ?? ""} className="w80" /></label>
            <label className="f">Consimțământ<select name="consimtamant" defaultValue={sp.consimtamant ?? ""}><option value="">toți</option><option value="da">da</option><option value="nu">nu</option></select></label>
            <button className="btn ghost">Arată</button>
            {active ? <Link href="/marketing#segmente" className="sub">șterge filtrele</Link> : null}
          </form>
          <p className="note">{describe(f, ename)}: <b>{lei(hit.length)}</b> oameni, din care <b>{lei(hitConsent)}</b> pot primi newslettere.</p>
          {active ? (
            <form action={saveSegmentAction} className="row" style={{ marginTop: 8 }}>
              <input type="hidden" name="back" value={back} />
              {F.map((k) => (sp[k] ? <input key={k} type="hidden" name={k} value={sp[k]} /> : null))}
              <input type="text" name="name" placeholder="Numele segmentului" className="w260" />
              <button className="btn">Salvează segmentul</button>
            </form>
          ) : null}
          <div className="scroll" style={{ marginTop: 12 }}>
            <table className="dt">
              <thead><tr><th className="l">Contact</th><th className="l">Oraș</th><th className="l">Evenimente</th><th className="l">Platforme</th><th>Cheltuit</th><th className="l">Ultima comandă</th><th className="l">Consimțământ</th></tr></thead>
              <tbody>
                {[...hit].sort((a, b) => b.spend - a.spend).slice(0, 15).map((p) => (
                  <tr key={p.id}>
                    <td className="l">{[p.first_name, p.last_name].filter(Boolean).join(" ") || "—"}<span className="sub2">{mask(p.email)}</span></td>
                    <td className="l">{p.city ?? "—"}</td>
                    <td className="l">{p.events.map(ename).join(", ")}</td>
                    <td className="l">{p.platforms.map((x) => plats.find((q) => q.id === x)?.name ?? x).join(", ")}</td>
                    <td>{lei(Math.round(p.spend))}</td>
                    <td className="l">{p.last ? dayMonth(p.last) : "—"}</td>
                    <td className="l">{p.consent ? <span className="tag ok">da</span> : <span className="tag">nu</span>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {segs.length ? (
            <table className="dt" style={{ marginTop: 14 }}>
              <thead><tr><th className="l">Segment salvat</th><th className="l">Reguli</th><th>Oameni</th><th>Cu consimțământ</th><th /></tr></thead>
              <tbody>
                {segs.map((s) => {
                  const z = size(s.filters);
                  const q = new URLSearchParams(Object.entries(s.filters).filter(([, v]) => v != null && v !== "").map(([k, v]) => [k, String(v)])).toString();
                  return (
                    <tr key={s.id}>
                      <td className="l"><Link href={`/marketing?${q}#segmente`}>{s.name}</Link></td>
                      <td className="l"><span className="sub2">{describe(s.filters, ename)}</span></td>
                      <td>{lei(z.size)}</td><td>{lei(z.consent)}</td>
                      <td>{s.owner_id === user.id ? <form action={deleteSegmentAction.bind(null, s.id)}><input type="hidden" name="back" value={back} /><button className="btn ghost" style={{ padding: "4px 10px" }}>șterge</button></form> : <span className="sub2">demo</span>}</td>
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
          <div className="ph2"><h3>Pixeli și tracking, o singură dată pentru toate platformele</h3></div>
          <div className="g2" style={{ marginBottom: 0 }}>
            <div>
              <form action={pixelsAction} className="map" style={{ gridTemplateColumns: "1fr 1fr" }}>
                <input type="hidden" name="back" value={back} />
                {(Object.keys(PIXEL_LABEL) as (keyof Pixels)[]).map((k) => (
                  <label key={k} className="f">{PIXEL_LABEL[k]}<input type="text" name={k} defaultValue={px[k] ?? ""} placeholder={k === "ga4" ? "G-XXXXXXXXXX" : k === "gads" ? "AW-123456789" : k === "meta" ? "123456789012345" : "C1ABCDEF2GHIJK"} /></label>
                ))}
                <div><button className="btn">Salvează</button></div>
              </form>
              <p className="sub" style={{ marginTop: 10 }}>Ce faci cu ele, pe fiecare canal:</p>
              <ul className="check">
                {plats.filter((p) => p.kind === "platforma").map((p) => (
                  <li key={p.id}>
                    <span><b>{p.name}</b>: în setările de organizator ale evenimentului (secțiunea de tracking / pixeli), lipește {Object.keys(px).length ? (Object.keys(px) as (keyof Pixels)[]).map((k) => `${PIXEL_LABEL[k].split(" (")[0]} ${px[k]}`).join(", ") : "ID-urile de mai sus"}. Dacă platforma nu are câmp pentru pixel, folosește linkurile de tracking HubStage.</span>
                  </li>
                ))}
                <li><span><b>Site-ul tău</b>: pune fragmentul de mai jos în &lt;head&gt;.</span></li>
              </ul>
            </div>
            <div>
              {code ? <pre className="code">{code}</pre> : <p className="sub">Adaugă cel puțin un ID ca să generăm fragmentul pentru site.</p>}
              <p className="note">Aceleași ID-uri pe toate platformele înseamnă că toate vânzările ajung în același cont GA4 / Meta, iar publicul pentru reclame (retargeting, lookalike) se construiește din toate canalele, nu doar din unul.</p>
            </div>
          </div>
        </section>

        <Attribution owner={user.id} back={back} />
        <Links owner={user.id} back={back} origin={origin} />
      </div>
    </>
  );
}
