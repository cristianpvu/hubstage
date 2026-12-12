import Link from "next/link";
import "../../../styles/pages/canale.css";
import { Header } from "@/components/Header";
import { requireUser } from "@/server/session";
import { requireEvent, pill } from "@/server/events";
import { metaOf } from "@/server/calc/sales";
import { platformTotals } from "@/server/calc/declaratii";
import { catalog, eventChannels, messagesOf, offersOf, OWN_KINDS, type OfferRow } from "@/server/channels";
import { demoMode } from "@/server/demo-mode";
import { today } from "@/server/legal/rules";
import { dateRo, lei, num1 } from "@/components/format";
import {
  acceptOfferAction, addChannelAction, createRfqAction, manualSalesAction, recordOfferAction, rejectOfferAction, removeChannelAction,
  requestReportsAction, saveTermsAction, simulateOffersAction,
} from "./actions";

export const dynamic = "force-dynamic";

const OFFER: Record<string, { label: string; tag: string }> = {
  asteptare: { label: "așteaptă răspuns", tag: "warn" }, primita: { label: "ofertă primită", tag: "ok" },
  acceptata: { label: "acceptată · contract", tag: "ok" }, respinsa: { label: "respinsă", tag: "" },
};

export default async function Canale({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ eroare?: string }> }) {
  const { id } = await params;
  const { eroare } = await searchParams;
  const event = await requireEvent(id);
  const user = await requireUser();
  const meta = metaOf(event);
  const channels = eventChannels(event, user.id);
  const others = catalog(user.id).filter((c) => !channels.some((x) => x.id === c.id) && c.kind === "platforma");
  const totals = Object.fromEntries(platformTotals(id).platforms.map((p) => [p.platformId, p]));
  const contracts = meta.contracts ?? {};
  const cats = meta.categories ?? [];
  const messages = messagesOf(id);
  const rfqs = offersOf(id);
  const now = today();
  const weekAgo = new Date(Date.parse(now) - 7 * 86400000).toISOString().slice(0, 10);
  const ticketing = channels.filter((c) => c.kind === "platforma");

  return (
    <>
      <Header event={pill(event)} active="canale" />
      <div className="wrap pg-canale">
        <div className="ph">
          <div>
            <h1>Canale de vânzare</h1>
            <p>Orice platformă, chiar și una pe care n-o cunoaștem, plus vânzarea ta proprie. Vânzările intră prin rapoarte, șablon CSV sau de mână.</p>
          </div>
        </div>
        {eroare ? <div className="panel" style={{ borderColor: "var(--bad)", marginBottom: 16 }}><span className="tag bad">nu s-a putut</span> {eroare}</div> : null}

        <section id="canale" className="panel">
          <div className="ph2"><h3>Canalele evenimentului</h3><div className="r"><span className="tag">{channels.length} canale</span></div></div>
          <div className="scroll">
            <table className="dt">
              <thead><tr><th className="l">Canal</th><th>Bilete</th><th>Încasări</th><th className="l">Contract și contact</th><th /></tr></thead>
              <tbody>
                {channels.map((c) => {
                  const t = totals[c.id];
                  const k = contracts[c.id];
                  return (
                    <tr key={c.id}>
                      <td className="l"><b><i style={{ display: "inline-block", width: 9, height: 9, borderRadius: 9, background: c.color ?? "var(--accent)", marginRight: 7 }} />{c.name}</b>
                        <span className="sub2">{c.kind === "proprie" ? "vânzare proprie" : c.owner_id ? "platformă adăugată de tine" : "platformă din catalog"}</span></td>
                      <td>{t ? lei(t.tickets) : "—"}</td>
                      <td>{t ? `${lei(t.gross)} lei` : "—"}</td>
                      <td className="l">
                        {c.kind === "proprie" ? <span className="sub">fără comision de platformă</span> : (
                          <form action={saveTermsAction.bind(null, id, c.id)} className="row">
                            <input type="text" name="procent" inputMode="decimal" className="w80" placeholder="%" defaultValue={k?.procent ? String(k.procent).replace(".", ",") : ""} aria-label="Comision din contract, %" />
                            <input type="text" name="email" className="w220" placeholder="emailul contactului de la platformă" defaultValue={k?.email ?? ""} aria-label="Emailul contactului" />
                            <button className="btn ghost">Salvează</button>
                            {k?.ref ? <span className="sub">{k.ref}</span> : null}
                          </form>
                        )}
                      </td>
                      <td>{t ? null : <form action={removeChannelAction.bind(null, id, c.id)}><button className="btn ghost" aria-label={`Scoate ${c.name}`}>Scoate</button></form>}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <form action={addChannelAction.bind(null, id)} className="row" style={{ marginTop: 14 }}>
            <select name="pick" defaultValue={others[0]?.id ?? "__nou"} aria-label="Ce canal adaugi">
              {others.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              <option value="__nou">Altă platformă (scrii numele)…</option>
              <option value="__propriu">Vânzare proprie…</option>
            </select>
            <input type="text" name="name" className="w220" placeholder="numele platformei, dacă e alta" />
            <select name="own" defaultValue={OWN_KINDS[0]} aria-label="Tipul vânzării proprii">{OWN_KINDS.map((k) => <option key={k}>{k}</option>)}</select>
            <button className="btn">Adaugă canal</button>
          </form>
          <p className="sub" style={{ marginTop: 8 }}>Nu depindem de nicio integrare: dacă platforma ta nu e în listă, scrii doar numele. Comisionul din contract e verificat apoi la fiecare decont.</p>
        </section>

        <section id="manual" className="panel">
          <div className="ph2"><h3>Adaugă vânzări de mână</h3><div className="r"><Link className="btn ghost" href={`/evenimente/${id}/canale/sablon`}>Descarcă șablonul CSV</Link></div></div>
          <form action={manualSalesAction.bind(null, id)} className="row">
            <select name="platform" aria-label="Canal">{channels.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select>
            <select name="category" aria-label="Categorie">{cats.map((c) => <option key={c.name} value={c.name}>{c.name} · {lei(c.price)} lei</option>)}</select>
            <input type="text" name="tickets" inputMode="numeric" className="w80" placeholder="bilete" required aria-label="Bilete" />
            <input type="text" name="price" inputMode="decimal" className="w80" placeholder="preț" defaultValue={cats[0] ? String(cats[0].price) : ""} required aria-label="Preț pe bilet" />
            <input type="text" name="commission" inputMode="decimal" className="w120" placeholder="comision (lei)" aria-label="Comision reținut, lei" />
            <input type="date" name="date" defaultValue={now} aria-label="Data vânzării" />
            <button className="btn">Adaugă</button>
          </form>
          <p className="sub" style={{ marginTop: 8 }}>
            Pentru casa de bilete, site-ul propriu sau o platformă fără rapoarte. Apar în vânzări marcate „declarat de organizator”.
            Pentru multe rânduri, completează șablonul și încarcă-l la <Link href={`/evenimente/${id}/rapoarte`} style={{ borderBottom: "1px solid var(--accent)" }}>Rapoarte</Link>: se citește direct, fără AI.
          </p>
        </section>

        <section id="mesaje" className="panel">
          <div className="ph2"><h3>Un singur mesaj către toate platformele</h3></div>
          <form action={requestReportsAction.bind(null, id)} className="row">
            <span className="sub">Cere raportul de vânzări pentru</span>
            <input type="date" name="from" defaultValue={weekAgo} aria-label="De la" />
            <span className="sub">–</span>
            <input type="date" name="to" defaultValue={now} aria-label="Până la" />
            <button className="btn">Cere rapoartele de la toate ({ticketing.length})</button>
          </form>
          <p className="sub" style={{ marginTop: 8 }}>Pleacă de la HubStage, în numele tău, către toate platformele evenimentului; răspunsurile vin la tine.{demoMode() ? " În demo, mesajele se păstrează aici, fără să fie trimise." : ""}</p>
          {messages.length ? messages.slice(0, 6).map((m) => {
            const to = JSON.parse(m.recipients) as { nume: string; email: string }[];
            const without = JSON.parse(m.without_email) as string[];
            return (
              <details key={m.id} className="msg">
                <summary>
                  <b>{m.subject}</b> <span className="sub">· {m.kind === "cerere_oferta" ? "cerere de ofertă" : m.kind === "anunt_eveniment" ? "anunț eveniment nou" : "cerere de rapoarte"} · {dateRo(m.created_at)}</span>{" "}
                  <span className="tag ok">{m.simulated ? "trimis (simulare)" : "trimis"}</span>
                </summary>
                <p className="sub" style={{ marginTop: 6 }}>
                  Către: {to.length ? to.map((r) => `${r.nume} <${r.email}>`).join(", ") : "—"}
                  {without.length ? ` · fără adresă încă: ${without.join(", ")} (adaugă emailul contactului mai sus)` : ""}
                </p>
                <pre>{m.body}</pre>
              </details>
            );
          }) : null}
        </section>

        <section id="broker" className="panel">
          <div className="ph2"><h3>Alege platforme noi: cerere de ofertă către toate deodată</h3></div>
          <form action={createRfqAction.bind(null, id)}>
            <div className="row">
              {catalog(user.id).filter((c) => c.kind === "platforma").map((c) => (
                <label key={c.id} className="chk"><input type="checkbox" name="platforms" value={c.id} defaultChecked={!channels.some((x) => x.id === c.id)} />{c.name}</label>
              ))}
            </div>
            <div className="row" style={{ marginTop: 10 }}>
              <input type="text" name="extra" className="w220" placeholder="alte platforme, separate prin virgulă" />
              <input type="text" name="note" style={{ flex: 1, minWidth: 220 }} placeholder="ce vrei de la ei (exclusivitate, marketing, control acces, termen de plată)" />
              <button className="btn">Trimite cererea de ofertă</button>
            </div>
          </form>
          <p className="sub" style={{ marginTop: 8 }}>Trimitem un singur brief (eveniment, dată, sală, categorii, prețuri) tuturor platformelor bifate. Ofertele se compară aici; cea acceptată devine contractul evenimentului.</p>

          {rfqs.map(({ rfq, offers }) => {
            const best = Math.min(...offers.filter((o) => o.commission != null && o.status !== "respinsa").map((o) => o.commission!));
            const waiting = offers.some((o) => o.status === "asteptare");
            return (
              <div key={rfq.id} style={{ marginTop: 16 }}>
                <div className="ph2">
                  <h3 style={{ fontSize: 14 }}>Cererea din {dateRo(rfq.created_at)} · {offers.length} platforme</h3>
                  <div className="r">{waiting && demoMode() ? <form action={simulateOffersAction.bind(null, id, rfq.id)}><button className="btn ghost">Simulează răspunsurile (demo)</button></form> : null}</div>
                </div>
                <div className="scroll">
                  <table className="dt offers">
                    <thead><tr><th className="l">Platformă</th><th>Comision</th><th>Taxa cumpărătorului</th><th>Plata banilor</th><th className="l">Stare</th><th className="l" /></tr></thead>
                    <tbody>
                      {offers.map((o: OfferRow) => {
                        const st = OFFER[o.status] ?? { label: o.status, tag: "" };
                        return (
                          <tr key={o.id} className={o.commission === best && o.status === "primita" ? "best" : undefined}>
                            <td className="l"><b style={{ fontFamily: "inherit", fontSize: 14 }}>{o.name}</b>{o.notes ? <span className="sub2">{o.notes}</span> : null}</td>
                            <td>{o.commission != null ? <b>{num1(o.commission)}%</b> : "—"}</td>
                            <td>{o.buyer_fee != null ? `${num1(o.buyer_fee)} lei` : "—"}</td>
                            <td>{o.payout_days != null ? `${o.payout_days} zile` : "—"}</td>
                            <td className="l"><span className={`tag ${st.tag}`}>{st.label}</span>{o.simulated ? <span className="sub2">simulare</span> : null}</td>
                            <td className="l">
                              {o.status === "asteptare" ? (
                                <form action={recordOfferAction.bind(null, id, o.id)} className="row">
                                  <input type="text" name="commission" inputMode="decimal" className="w80" placeholder="%" required aria-label="Comision" />
                                  <input type="text" name="buyer_fee" inputMode="decimal" className="w80" placeholder="lei/bilet" aria-label="Taxa cumpărătorului" />
                                  <input type="text" name="payout_days" inputMode="numeric" className="w80" placeholder="zile" aria-label="Zile până la plată" />
                                  <input type="hidden" name="notes" value="" />
                                  <button className="btn ghost">Notează oferta</button>
                                </form>
                              ) : o.status === "primita" ? (
                                <div className="row">
                                  <form action={acceptOfferAction.bind(null, id, o.id)}><button className="btn">Acceptă și generează contractul</button></form>
                                  <form action={rejectOfferAction.bind(null, id, o.id)}><button className="btn ghost">Respinge</button></form>
                                </div>
                              ) : o.contract_file ? (
                                <a className="btn ghost" href={`/api/filings/${id}/${encodeURIComponent(o.contract_file)}`} target="_blank" rel="noreferrer">Contractul (PDF)</a>
                              ) : null}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            );
          })}
        </section>
      </div>
    </>
  );
}
