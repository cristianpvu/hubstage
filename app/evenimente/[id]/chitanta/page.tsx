import Link from "next/link";
import "../../../styles/pages/chitanta.css";
import { Header } from "@/components/Header";
import { requireEvent, pill } from "@/server/events";
import { ticketBreakdown } from "@/server/calc/bilet";
import { computeDeclarations } from "@/server/calc/declaratii";
import { eventCurrency, eventTotals, metaOf } from "@/server/calc/sales";
import { unit } from "@/money";
import { today } from "@/server/legal/rules";
import { dateRo, lei, lei2, money, num1 } from "@/components/format";
import { publicToken } from "@/server/public-link";
import { t } from "@/i18n";

export const dynamic = "force-dynamic";

export default async function Chitanta({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ cat?: string }> }) {
  const { id } = await params;
  const { cat } = await searchParams;
  const event = await requireEvent(id);
  const meta = metaOf(event);
  const cats = meta.categories ?? [];
  const chosen = cats.find((c) => c.name === cat) ?? cats[Math.min(2, cats.length - 1)] ?? null;
  // Prețurile sunt în moneda evenimentului; comisionul mediu real reținut de platforme (din rapoartele confirmate).
  const cur = eventCurrency(event);
  const u = unit(cur);
  const tot = eventTotals(event);
  const rep = computeDeclarations(id);
  const commissionPct = tot.gross ? Math.round((tot.commission / tot.gross) * 1000) / 10 : 0;
  const price = chosen?.price ?? 0;
  const b = ticketBreakdown(price, commissionPct, undefined, event.kind, rep.profile.platitorTva !== false, cur);
  const publicUrl = `/bilet/${event.id}/${publicToken(event.id)}${chosen ? `?cat=${encodeURIComponent(chosen.name)}` : ""}`;
  const pct = (n: number) => (price ? Math.round((n / price) * 100) : 0);
  const taxPct = b.taxes != null ? pct(b.taxes) : null;
  const stagePct = b.stage != null ? 100 - (taxPct ?? 0) - pct(b.commission) : null;

  return (
    <>
      <Header event={pill(event)} active="chitanta" />
      <div className="wrap pg-chitanta">
        {cats.length > 1 ? (
          <div className="toolbar" style={{ marginTop: 26 }}>
            <div className="seg">
              {cats.map((c) => <Link key={c.name} href={`?cat=${encodeURIComponent(c.name)}`} className={c === chosen ? "on" : undefined}>{c.name} · {money(c.price, cur)}</Link>)}
            </div>
          </div>
        ) : null}
        {chosen ? (
          <div className="lay">
            <div className="rc">
              <h2>{t(`Unde merg cei ${money(price, cur)} ai tăi`, `Where your ${money(price, cur)} goes`)}</h2>
              <div className="ev">{[event.name, event.venue].filter(Boolean).join(" · ").toUpperCase()}<br />{dateRo(event.starts_at)} · {chosen.name.toUpperCase()}</div>
              <hr />
              {b.parts.map((p) => (
                <div key={p.id} className={`ln${p.ok ? "" : " gap"}`}>
                  <span>{p.ok ? p.label : `${p.label}: de completat`}</span>
                  <span>{p.ok ? lei2(p.amount) : "—"}</span>
                </div>
              ))}
              <div className="ln"><span>{t("Comision platformă", "Platform commission")} {num1(commissionPct)}%</span><span>{lei2(b.commission)}</span></div>
              <hr />
              <div className="art"><span>{t("Artiști, sală, producție", "Artists, venue, production")}</span><span>{b.stage == null ? "—" : lei2(b.stage)}</span></div>
              <div className="tot"><span>TOTAL</span><span>{lei2(price)} {u.toUpperCase()}</span></div>
              <div className="bc" />
              <small>{b.gaps ? t(`${b.gaps} cote în pregătire`, `${b.gaps} rates being prepared`) : t(`Cote valabile la ${dateRo(today())} · calculat de HubStage`, `Rates valid on ${dateRo(today())} · calculated by HubStage`)}</small>
            </div>

            <div className="r">
              <div className="big">{t("Chitanța", "The receipt")}<small>{t("pe care o poți arăta fanilor", "you can show your fans")}</small></div>
              <p className="lead">{t("Fiecare fan vede cât din biletul lui ajunge la stat și cât la scenă, din vânzările reale și din cotele verificate.", "Every fan sees how much of their ticket goes to the state and how much to the show, from real sales and verified rates.")}</p>
              <div className="stats">
                <div><b>{taxPct == null ? "—" : `${taxPct}%`}</b><span>{t("taxe și drepturi", "taxes and royalties")}</span></div>
                <div><b>{num1(commissionPct)}%</b><span>{t("comision platformă", "platform commission")}</span></div>
                <div><b style={{ color: "var(--pink)" }}>{stagePct == null ? "—" : `${stagePct}%`}</b><span>{t("ajung la scenă", "goes to the show")}</span></div>
              </div>
              {b.gaps ? (
                <div className="panel" style={{ marginTop: 22, borderColor: "var(--bad)" }}>
                  <h3>{t("Chitanța se poate publica în curând", "The receipt can be published soon")}</h3>
                  <p className="s">{t(`${b.gaps} din ${b.parts.length} cote sunt încă în pregătire. Nu arătăm fanilor procente estimate; cotele apar aici singure, din textul oficial.`, `${b.gaps} of ${b.parts.length} rates are still being prepared. We don't show fans estimated percentages; the rates appear here on their own, from the official text.`)}</p>
                </div>
              ) : null}
              <div className="fm">
                <figure>
                  <div className="story">
                    <span>{t(`Biletul tău de ${money(price, cur)}`, `Your ${money(price, cur)} ticket`)}</span>
                    <b>{b.taxes == null ? `— ${u}` : money(b.taxes, cur)}<br />taxe</b>
                    <div className="seg">
                      <div><span>{t("Taxe și drepturi", "Taxes and royalties")}</span><span>{b.taxes == null ? "—" : lei2(b.taxes)}</span></div>
                      <div><span>{t("Platformă", "Platform")}</span><span>{lei2(b.commission)}</span></div>
                      <div><span>{t("Scena", "The show")}</span><span>{b.stage == null ? "—" : lei2(b.stage)}</span></div>
                    </div>
                  </div>
                  <figcaption>Story 9:16</figcaption>
                </figure>
                <figure>
                  <div className="post">
                    <b>{t(`Din 100 ${cur === "RON" ? "de lei" : cur},`, `Of every 100 ${cur},`)}<br /><em>{taxPct ?? "—"}</em> {t("sunt taxe.", "is tax.")}</b>
                    <div className="waffle" aria-hidden="true">
                      {Array.from({ length: 100 }, (_, i) => (
                        <i key={i} style={{ background: taxPct == null ? (i < pct(b.commission) ? "var(--lav)" : "var(--l)") : i < taxPct ? "var(--pink)" : i < taxPct + pct(b.commission) ? "var(--lav)" : undefined }} />
                      ))}
                    </div>
                  </div>
                  <figcaption>{t("Postare 1:1", "Post 1:1")}</figcaption>
                </figure>
              </div>
              {b.gaps ? null : (
                <p className="sub" style={{ marginTop: 18 }}>
                  {t("Link public pentru fani, fără cont: ", "Public link for fans, no account needed: ")}<Link href={publicUrl} target="_blank" style={{ borderBottom: "1px solid var(--accent)", color: "var(--t)" }}>{t("deschide chitanța publică", "open the public receipt")}</Link>{t(". Îl poți pune în descrierea evenimentului sau în story.", ". Add it to the event description or a story.")}
                </p>
              )}
            </div>
          </div>
        ) : (
          <div className="panel" style={{ marginTop: 30 }}>
            <h3>{t("Adaugă categoriile de bilete", "Add ticket categories")}</h3>
            <p className="s">{t("Chitanța pornește de la prețul unui bilet. Evenimentul nu are încă categorii cu preț.", "The receipt starts from a ticket price. This event has no priced categories yet.")}</p>
          </div>
        )}
      </div>
    </>
  );
}
