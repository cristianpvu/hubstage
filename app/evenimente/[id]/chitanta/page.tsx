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
  const t = eventTotals(event);
  const rep = computeDeclarations(id);
  const commissionPct = t.gross ? Math.round((t.commission / t.gross) * 1000) / 10 : 0;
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
              {cats.map((c) => <Link key={c.name} href={`?cat=${encodeURIComponent(c.name)}`} className={c === chosen ? "on" : undefined}>{c.name} · {lei(c.price)} lei</Link>)}
            </div>
          </div>
        ) : null}
        {chosen ? (
          <div className="lay">
            <div className="rc">
              <h2>Unde merg cei {money(price, cur)} ai tăi</h2>
              <div className="ev">{[event.name, event.venue].filter(Boolean).join(" · ").toUpperCase()}<br />{dateRo(event.starts_at)} · {chosen.name.toUpperCase()}</div>
              <hr />
              {b.parts.map((p) => (
                <div key={p.id} className={`ln${p.ok ? "" : " gap"}`}>
                  <span>{p.ok ? p.label : `${p.label}: de completat`}</span>
                  <span>{p.ok ? lei2(p.amount) : "—"}</span>
                </div>
              ))}
              <div className="ln"><span>Comision platformă {num1(commissionPct)}%</span><span>{lei2(b.commission)}</span></div>
              <hr />
              <div className="art"><span>Artiști, sală, producție</span><span>{b.stage == null ? "—" : lei2(b.stage)}</span></div>
              <div className="tot"><span>TOTAL</span><span>{lei2(price)} {u.toUpperCase()}</span></div>
              <div className="bc" />
              <small>{b.gaps ? `${b.gaps} cote în pregătire` : `Cote valabile la ${dateRo(today())} · calculat de HubStage`}</small>
            </div>

            <div className="r">
              <div className="big">Chitanța<small>pe care o poți arăta fanilor</small></div>
              <p className="lead">Fiecare fan vede cât din biletul lui ajunge la stat și cât la scenă, din vânzările reale și din cotele verificate.</p>
              <div className="stats">
                <div><b>{taxPct == null ? "—" : `${taxPct}%`}</b><span>taxe și drepturi</span></div>
                <div><b>{num1(commissionPct)}%</b><span>comision platformă</span></div>
                <div><b style={{ color: "var(--pink)" }}>{stagePct == null ? "—" : `${stagePct}%`}</b><span>ajung la scenă</span></div>
              </div>
              {b.gaps ? (
                <div className="panel" style={{ marginTop: 22, borderColor: "var(--bad)" }}>
                  <h3>Chitanța se poate publica în curând</h3>
                  <p className="s">{b.gaps} din {b.parts.length} cote sunt încă în pregătire. Nu arătăm fanilor procente estimate; cotele apar aici singure, din textul oficial.</p>
                </div>
              ) : null}
              <div className="fm">
                <figure>
                  <div className="story">
                    <span>Biletul tău de {money(price, cur)}</span>
                    <b>{b.taxes == null ? `— ${u}` : money(b.taxes, cur)}<br />taxe</b>
                    <div className="seg">
                      <div><span>Taxe și drepturi</span><span>{b.taxes == null ? "—" : lei2(b.taxes)}</span></div>
                      <div><span>Platformă</span><span>{lei2(b.commission)}</span></div>
                      <div><span>Scena</span><span>{b.stage == null ? "—" : lei2(b.stage)}</span></div>
                    </div>
                  </div>
                  <figcaption>Story 9:16</figcaption>
                </figure>
                <figure>
                  <div className="post">
                    <b>Din 100 {cur === "RON" ? "de lei" : cur},<br /><em>{taxPct ?? "—"}</em> sunt taxe.</b>
                    <div className="waffle" aria-hidden="true">
                      {Array.from({ length: 100 }, (_, i) => (
                        <i key={i} style={{ background: taxPct == null ? (i < pct(b.commission) ? "var(--lav)" : "var(--l)") : i < taxPct ? "var(--pink)" : i < taxPct + pct(b.commission) ? "var(--lav)" : undefined }} />
                      ))}
                    </div>
                  </div>
                  <figcaption>Postare 1:1</figcaption>
                </figure>
              </div>
              {b.gaps ? null : (
                <p className="sub" style={{ marginTop: 18 }}>
                  Link public pentru fani, fără cont: <Link href={publicUrl} target="_blank" style={{ borderBottom: "1px solid var(--accent)", color: "var(--t)" }}>deschide chitanța publică</Link>. Îl poți pune în descrierea evenimentului sau în story.
                </p>
              )}
            </div>
          </div>
        ) : (
          <div className="panel" style={{ marginTop: 30 }}>
            <h3>Adaugă categoriile de bilete</h3>
            <p className="s">Chitanța pornește de la prețul unui bilet. Evenimentul nu are încă categorii cu preț.</p>
          </div>
        )}
      </div>
    </>
  );
}
