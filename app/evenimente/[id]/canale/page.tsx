import Link from "next/link";
import "../../../styles/pages/canale.css";
import { Header } from "@/components/Header";
import { requireUser } from "@/server/session";
import { requireEvent, pill } from "@/server/events";
import { eventCurrency, eventTotals, metaOf, platformSales } from "@/server/calc/sales";
import { catalog, eventChannels, messagesOf, offersOf, OWN_KINDS, ownKindName, type OfferRow } from "@/server/channels";
import { today } from "@/server/legal/rules";
import { dateRo, lei, money, num1 } from "@/components/format";
import { unit } from "@/money";
import { plural, t } from "@/i18n";
import {
  acceptOfferAction, addChannelAction, createRfqAction, manualSalesAction, recordOfferAction, rejectOfferAction, removeChannelAction,
  requestReportsAction, saveTermsAction,
} from "./actions";

export const dynamic = "force-dynamic";

const offerState = (s: string) => ({
  asteptare: { label: t("așteaptă răspuns", "awaiting reply"), tag: "warn" },
  primita: { label: t("ofertă primită", "offer received"), tag: "ok" },
  acceptata: { label: t("acceptată · contract", "accepted · contract"), tag: "ok" },
  respinsa: { label: t("respinsă", "declined"), tag: "" },
})[s] ?? { label: s, tag: "" };

/** Linkul care deschide mesajul gata completat în clientul de email al organizatorului. */
const mailto = (to: string[], subject: string, body: string) =>
  `mailto:${to.map(encodeURIComponent).join(",")}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;

export default async function Canale({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ eroare?: string }> }) {
  const { id } = await params;
  const { eroare } = await searchParams;
  const event = await requireEvent(id);
  const user = await requireUser();
  const meta = metaOf(event);
  const cur = eventCurrency(event);
  const channels = eventChannels(event, user.id);
  const others = catalog(user.id).filter((c) => !channels.some((x) => x.id === c.id) && c.kind === "platforma");
  const sales = Object.fromEntries(platformSales(event, cur).map((p) => [p.platformId, p]));
  const totals = eventTotals(event);
  const contracts = meta.contracts ?? {};
  const cats = meta.categories ?? [];
  const messages = messagesOf(id);
  const rfqs = offersOf(id);
  const now = today();
  const weekAgo = new Date(Date.parse(now) - 7 * 86400000).toISOString().slice(0, 10);
  const ticketing = channels.filter((c) => c.kind === "platforma");
  const own = channels.length - ticketing.length;
  const withContract = ticketing.filter((c) => contracts[c.id]?.procent != null && contracts[c.id]!.procent > 0);
  const missingContact = ticketing.filter((c) => !(contracts[c.id]?.email ?? c.email));

  return (
    <>
      <Header event={pill(event)} active="canale" />
      <div className="wrap pg-canale">
        <div className="ph">
          <div>
            <h1>{t("Canale", "Channels")}</h1>
            <p>{t(
              "Toate locurile de unde vin vânzările: platforme din catalog, platforme noi (doar numele) și vânzarea ta proprie.",
              "Everywhere your sales come from: catalog platforms, any other platform (just its name) and your own direct sales.",
            )}</p>
          </div>
        </div>

        {eroare ? <div className="alert" role="alert"><b>{t("Nu s-a putut salva.", "Couldn't save.")}</b>{eroare}</div> : null}

        <div className="kpis k4">
          <div className="kpi">
            <span>{t("Canale de vânzare", "Sales channels")}</span><b>{channels.length}</b>
            <em>{t(`${ticketing.length} ${ticketing.length === 1 ? "platformă" : "platforme"}${own ? `, ${own} ${own === 1 ? "vânzare proprie" : "vânzări proprii"}` : ""}`, `${ticketing.length} ${ticketing.length === 1 ? "platform" : "platforms"}${own ? `, ${own} direct` : ""}`)}</em>
          </div>
          <div className="kpi"><span>{t("Bilete vândute", "Tickets sold")}</span><b>{lei(totals.tickets)}</b><em>{t("pe toate canalele", "across all channels")}</em></div>
          <div className="kpi"><span>{t("Încasat brut", "Gross sales")}</span><b>{lei(totals.gross)}<small>{unit(cur)}</small></b><em>{totals.gross ? t(`comision mediu ${num1((totals.commission / totals.gross) * 100)}%`, `average commission ${num1((totals.commission / totals.gross) * 100)}%`) : t("încă fără vânzări", "no sales yet")}</em></div>
          <div className={`kpi${missingContact.length ? " warn" : ""}`}>
            <span>{t("Contracte și contacte", "Contracts and contacts")}</span><b>{withContract.length}<small>/{ticketing.length}</small></b>
            <em>{missingContact.length ? t(`${missingContact.length} fără emailul contactului`, `${missingContact.length} missing a contact email`) : t("toate complete", "all complete")}</em>
          </div>
        </div>

        <section id="canale" className="panel">
          <div className="ph2"><h3>{t("Canalele evenimentului", "Event channels")}</h3><div className="r"><span className="tag">{channels.length}</span></div></div>
          <div className="chl">
            <div className="chl-h">
              <span>{t("Canal", "Channel")}</span><span>{t("Bilete", "Tickets")}</span><span>{t("Brut", "Gross")}, {unit(cur)}</span>
              <span>{t("Pondere", "Share")}</span><span>{t("Comision", "Commission")}</span><span>{t("Contact pentru rapoarte", "Reporting contact")}</span><span />
            </div>
            {channels.map((c) => {
              const s = sales[c.id];
              const k = contracts[c.id];
              const email = k?.email ?? c.email;
              const share = totals.gross && s ? Math.round((s.gross / totals.gross) * 100) : 0;
              const kind = c.kind === "proprie" ? t("vânzare proprie", "direct sales") : c.owner_id ? t("adăugată de tine", "added by you") : t("din catalog", "from the catalog");
              return (
                <details key={c.id} className="ch">
                  <summary>
                    <span className="nm"><i className="dot" style={{ background: c.color ?? "var(--accent)" }} /><b>{c.name}</b><small>{kind}</small></span>
                    <span className="n">{s ? lei(s.tickets) : "—"}</span>
                    <span className="n">{s ? lei(s.gross) : "—"}</span>
                    <span className="sh"><i style={{ width: `${share}%`, background: c.color ?? "var(--accent)" }} /><em>{share}%</em></span>
                    <span className="n">{c.kind === "proprie" ? "—" : k?.procent ? `${num1(k.procent)}%` : <span className="tag warn">{t("lipsește", "missing")}</span>}</span>
                    <span className="em">{c.kind === "proprie" ? <span className="muted">{t("nu e cazul", "not needed")}</span> : email ? email : <span className="tag warn">{t("adaugă emailul", "add email")}</span>}</span>
                    <span className="ed">{t("Editează", "Edit")}</span>
                  </summary>
                  <div className="ch-body">
                    {c.kind === "proprie" ? (
                      <p className="note">{t("Vânzarea proprie nu are comision de platformă. Adaugă vânzările ei mai jos sau încarcă șablonul CSV la Rapoarte.", "Direct sales have no platform commission. Add them below, or upload the CSV template under Reports.")}</p>
                    ) : (
                      <form action={saveTermsAction.bind(null, id, c.id)} className="fields terms">
                        <label className="fld"><span>{t("Comision din contract, %", "Contract commission, %")}</span>
                          <input className="ctl" type="text" name="procent" inputMode="decimal" placeholder="6,5" defaultValue={k?.procent ? num1(k.procent) : ""} /></label>
                        <label className="fld"><span>{t("Emailul contactului de la platformă", "Platform contact email")}</span>
                          <input className="ctl" type="email" name="email" placeholder={t("rapoarte@platforma.ro", "reports@platform.com")} defaultValue={k?.email ?? ""} /></label>
                        <div className="acts"><button className="btn">{t("Salvează", "Save")}</button></div>
                        {k?.ref ? <p className="note full">{t("Contract", "Contract")}: {k.ref}</p> : null}
                      </form>
                    )}
                    {s ? null : (
                      <form action={removeChannelAction.bind(null, id, c.id)} className="rm">
                        <button className="btn ghost sm">{t(`Scoate ${c.name} din eveniment`, `Remove ${c.name} from this event`)}</button>
                      </form>
                    )}
                  </div>
                </details>
              );
            })}
            {!channels.length ? <p className="note" style={{ padding: "14px 0" }}>{t("Evenimentul nu are încă niciun canal. Adaugă primul mai jos.", "No channels yet. Add the first one below.")}</p> : null}
          </div>
          <form action={addChannelAction.bind(null, id)} className="fields add">
            <label className="fld"><span>{t("Adaugă un canal", "Add a channel")}</span>
              <select className="ctl" name="pick" defaultValue={others[0]?.id ?? "__nou"}>
                {others.length ? <optgroup label={t("Platforme", "Platforms")}>{others.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</optgroup> : null}
                <option value="__nou">{t("Altă platformă…", "Another platform…")}</option>
                <option value="__propriu">{t("Vânzare proprie…", "Direct sales…")}</option>
              </select></label>
            <label className="fld"><span>{t("Numele platformei (dacă e alta)", "Platform name (if another)")}</span>
              <input className="ctl" type="text" name="name" placeholder={t("ex. Bilete.ro", "e.g. Bilete.ro")} /></label>
            <label className="fld"><span>{t("Tipul vânzării proprii", "Kind of direct sales")}</span>
              <select className="ctl" name="own" defaultValue={OWN_KINDS[0]}>{OWN_KINDS.map((k) => <option key={k} value={k}>{ownKindName(k)}</option>)}</select></label>
            <div className="acts"><button className="btn">{t("Adaugă canalul", "Add channel")}</button></div>
          </form>
        </section>

        <div className="g2c">
          <section id="manual" className="panel">
            <div className="ph2">
              <h3>{t("Vânzări introduse de mână", "Enter sales manually")}</h3>
              <div className="r"><Link className="btn ghost sm" href={`/evenimente/${id}/canale/sablon`}>{t("Șablon CSV", "CSV template")}</Link></div>
            </div>
            <form action={manualSalesAction.bind(null, id)} className="fields manual">
              <label className="fld"><span>{t("Canal", "Channel")}</span>
                <select className="ctl" name="platform">{channels.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
              <label className="fld"><span>{t("Categorie", "Category")}</span>
                <select className="ctl" name="category">{cats.map((c) => <option key={c.name} value={c.name}>{c.name} · {money(c.price, cur)}</option>)}</select></label>
              <label className="fld"><span>{t("Data vânzării", "Sale date")}</span><input className="ctl" type="date" name="date" defaultValue={now} /></label>
              <label className="fld"><span>{t("Bilete", "Tickets")}</span><input className="ctl" type="text" name="tickets" inputMode="numeric" placeholder="0" required /></label>
              <label className="fld"><span>{t("Preț pe bilet", "Price per ticket")}, {unit(cur)}</span><input className="ctl" type="text" name="price" inputMode="decimal" defaultValue={cats[0] ? String(cats[0].price) : ""} required /></label>
              <label className="fld"><span>{t("Comision reținut", "Commission withheld")}, {unit(cur)}</span><input className="ctl" type="text" name="commission" inputMode="decimal" placeholder="0" /></label>
              <div className="acts full"><button className="btn">{t("Adaugă vânzările", "Add sales")}</button></div>
            </form>
            <p className="note">
              {t("Pentru casa de bilete, site-ul propriu sau o platformă fără rapoarte. Apar în vânzări ca „declarat de organizator”. Pentru multe rânduri, completează șablonul CSV și încarcă-l la ", "For your box office, own website or a platform without reports. They show in sales as “declared by the organizer”. For many rows, fill in the CSV template and upload it under ")}
              <Link href={`/evenimente/${id}/rapoarte`}>{t("Rapoarte", "Reports")}</Link>.
            </p>
          </section>

          <section id="mesaje" className="panel">
            <div className="ph2"><h3>{t("Cere rapoartele de la toate platformele", "Request reports from every platform")}</h3></div>
            <form action={requestReportsAction.bind(null, id)} className="fields period">
              <label className="fld"><span>{t("De la", "From")}</span><input className="ctl" type="date" name="from" defaultValue={weekAgo} /></label>
              <label className="fld"><span>{t("Până la", "To")}</span><input className="ctl" type="date" name="to" defaultValue={now} /></label>
              <div className="acts"><button className="btn">{t(`Pregătește mesajul (${ticketing.length})`, `Prepare the message (${ticketing.length})`)}</button></div>
            </form>
            <p className="note">{t("Un singur mesaj, pentru toate platformele evenimentului. Îl deschizi gata completat în emailul tău și îl trimiți de acolo; răspunsurile vin direct la tine.", "One message for every platform on the event. It opens ready to send in your email; replies come straight to you.")}</p>
            {messages.length ? (
              <ul className="msgs">
                {messages.slice(0, 5).map((m) => {
                  const to = JSON.parse(m.recipients) as { nume: string; email: string }[];
                  const without = JSON.parse(m.without_email) as string[];
                  return (
                    <li key={m.id}>
                      <details>
                        <summary>
                          <span className="ic">{m.kind === "cerere_oferta" ? "RFP" : "@"}</span>
                          <span className="tx"><b>{m.subject}</b><small>{dateRo(m.created_at)} · {to.length ? to.map((r) => r.nume).join(", ") : t("fără destinatari", "no recipients")}</small></span>
                          {to.length ? <a className="btn ghost sm" href={mailto(to.map((r) => r.email), m.subject, m.body)}>{t("Deschide în email", "Open in email")}</a> : null}
                        </summary>
                        {without.length ? <p className="note warn">{t(`Fără adresă: ${without.join(", ")}. Adaugă emailul contactului în lista de canale.`, `No address for ${without.join(", ")}. Add the contact email in the channel list.`)}</p> : null}
                        <pre>{m.body}</pre>
                      </details>
                    </li>
                  );
                })}
              </ul>
            ) : null}
          </section>
        </div>

        <section id="broker" className="panel">
          <div className="ph2"><h3>{t("Cere oferte de la platforme noi", "Get offers from new platforms")}</h3></div>
          <form action={createRfqAction.bind(null, id)} className="rfq">
            <div className="fld"><span>{t("Către", "To")}</span>
              <div className="picks">
                {catalog(user.id).filter((c) => c.kind === "platforma").map((c) => (
                  <label key={c.id} className="pick"><input type="checkbox" name="platforms" value={c.id} defaultChecked={!channels.some((x) => x.id === c.id)} /><i className="dot" style={{ background: c.color ?? "var(--accent)" }} />{c.name}</label>
                ))}
              </div>
            </div>
            <div className="fields two">
              <label className="fld"><span>{t("Alte platforme", "Other platforms")}</span><input className="ctl" type="text" name="extra" placeholder={t("separate prin virgulă", "comma-separated")} /></label>
              <label className="fld"><span>{t("Ce vrei de la ei", "What you need from them")}</span><input className="ctl" type="text" name="note" placeholder={t("exclusivitate, marketing, control acces, termen de plată", "exclusivity, marketing, access control, payout terms")} /></label>
            </div>
            <div className="acts"><button className="btn">{t("Pregătește cererea de ofertă", "Prepare the request")}</button></div>
          </form>
          <p className="note">{t("Același brief (eveniment, dată, sală, categorii, prețuri) pentru toate platformele bifate. Notezi ofertele aici, le compari, iar cea acceptată devine contractul evenimentului.", "The same brief (event, date, venue, categories, prices) for every ticked platform. Record the offers here, compare them, and the accepted one becomes the event contract.")}</p>

          {rfqs.map(({ rfq, offers }) => {
            const best = Math.min(...offers.filter((o) => o.commission != null && o.status !== "respinsa").map((o) => o.commission!));
            return (
              <div key={rfq.id} className="rfq-res">
                <div className="rfq-h"><b>{t(`Cererea din ${dateRo(rfq.created_at)}`, `Request of ${dateRo(rfq.created_at)}`)}</b><span className="tag">{offers.length} {plural(offers.length, ["platformă", "platforme"], ["platform", "platforms"])}</span></div>
                <div className="scroll">
                  <table className="dt offers">
                    <thead><tr><th className="l">{t("Platformă", "Platform")}</th><th>{t("Comision", "Commission")}</th><th>{t("Taxa cumpărătorului", "Buyer fee")}</th><th>{t("Plata banilor", "Payout")}</th><th className="l">{t("Stare", "Status")}</th><th className="l" /></tr></thead>
                    <tbody>
                      {offers.map((o: OfferRow) => {
                        const st = offerState(o.status);
                        return (
                          <tr key={o.id} className={o.commission === best && o.status === "primita" ? "best" : undefined}>
                            <td className="l"><b className="pn">{o.name}</b>{o.notes ? <span className="sub2">{o.notes}</span> : null}</td>
                            <td>{o.commission != null ? <b className="big">{num1(o.commission)}%</b> : "—"}</td>
                            <td>{o.buyer_fee != null ? money(o.buyer_fee, cur, true) : "—"}</td>
                            <td>{o.payout_days != null ? t(`${o.payout_days} zile`, `${o.payout_days} days`) : "—"}</td>
                            <td className="l"><span className={`tag ${st.tag}`}>{st.label}</span></td>
                            <td className="l">
                              {o.status === "asteptare" ? (
                                <form action={recordOfferAction.bind(null, id, o.id)} className="offer-in">
                                  <input className="ctl" type="text" name="commission" inputMode="decimal" placeholder={t("comision %", "commission %")} required aria-label={t("Comision", "Commission")} />
                                  <input className="ctl" type="text" name="buyer_fee" inputMode="decimal" placeholder={t(`taxă, ${unit(cur)}`, `fee, ${unit(cur)}`)} aria-label={t("Taxa cumpărătorului", "Buyer fee")} />
                                  <input className="ctl" type="text" name="payout_days" inputMode="numeric" placeholder={t("zile", "days")} aria-label={t("Zile până la plată", "Days to payout")} />
                                  <input type="hidden" name="notes" value="" />
                                  <button className="btn ghost sm">{t("Notează", "Record")}</button>
                                </form>
                              ) : o.status === "primita" ? (
                                <div className="acts" style={{ justifyContent: "flex-start" }}>
                                  <form action={acceptOfferAction.bind(null, id, o.id)}><button className="btn sm">{t("Acceptă și generează contractul", "Accept and create the contract")}</button></form>
                                  <form action={rejectOfferAction.bind(null, id, o.id)}><button className="btn ghost sm">{t("Respinge", "Decline")}</button></form>
                                </div>
                              ) : o.contract_file ? (
                                <a className="btn ghost sm" href={`/api/filings/${id}/${encodeURIComponent(o.contract_file)}`} target="_blank" rel="noreferrer">{t("Contractul (PDF)", "Contract (PDF)")}</a>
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
