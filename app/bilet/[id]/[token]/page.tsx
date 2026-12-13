import Link from "next/link";
import { notFound } from "next/navigation";
import "../../../styles/pages/chitanta.css";
import { getEvent } from "@/server/events";
import { computeDeclarations } from "@/server/calc/declaratii";
import { ticketBreakdown } from "@/server/calc/bilet";
import { metaOf } from "@/server/calc/sales";
import { today } from "@/server/legal/rules";
import { validToken } from "@/server/public-link";
import { dateRo, lei2, money, num1 } from "@/components/format";
import { t } from "@/i18n";
import { LangSwitch } from "@/components/LangSwitch";
import { eventCurrency } from "@/server/calc/sales";

export const dynamic = "force-dynamic";

// Chitanța publică, pentru fani (fără cont): unde merg banii dintr-un bilet. Se vede doar cu tokenul semnat al
// evenimentului și doar când toate cotele sunt confirmate pe textul oficial (nu arătăm procente estimate).
const ARTISTI = ["ucmr-ada", "credidam", "upfr"];

export default async function BiletPublic({ params, searchParams }: { params: Promise<{ id: string; token: string }>; searchParams: Promise<{ cat?: string }> }) {
  const { id, token } = await params;
  const { cat } = await searchParams;
  const event = getEvent(id);
  if (!event || !validToken(id, token)) notFound();
  const cats = metaOf(event).categories ?? [];
  const chosen = cats.find((c) => c.name === cat) ?? cats[Math.min(2, cats.length - 1)] ?? null;
  const rep = computeDeclarations(id);
  const commissionPct = rep.totals.gross ? Math.round((rep.totals.commission / rep.totals.gross) * 1000) / 10 : 0;
  const price = chosen?.price ?? 0;
  const b = ticketBreakdown(price, commissionPct, undefined, event.kind, rep.profile.platitorTva !== false);
  if (!chosen || b.gaps) notFound();
  const artists = b.parts.filter((p) => p.ok && ARTISTI.includes(p.id)).reduce((a, p) => a + (p.ok ? p.amount : 0), 0);
  const accent = /^#[0-9a-f]{6}$/i.test(event.accent) ? event.accent : "#7B5CFF";
  const cur = eventCurrency(event);

  return (
    <>
      <style>{`:root{--accent:${accent}}`}</style>
      <div className="wrap pg-chitanta" style={{ paddingTop: 30, paddingBottom: 40 }}>
        <div className="toolbar">
          {cats.length > 1 ? (
            <div className="seg">
              {cats.map((c) => <Link key={c.name} href={`?cat=${encodeURIComponent(c.name)}`} className={c === chosen ? "on" : undefined}>{c.name} · {money(c.price, cur)}</Link>)}
            </div>
          ) : null}
          <span className="sp" />
          <LangSwitch />
        </div>
        <div className="lay">
          <div className="rc">
            <h2>{t(`Unde merg cei ${money(price, cur)} ai tăi`, `Where your ${money(price, cur)} goes`)}</h2>
            <div className="ev">{[event.name, event.venue].filter(Boolean).join(" · ").toUpperCase()}<br />{dateRo(event.starts_at)} · {chosen.name.toUpperCase()}</div>
            <hr />
            {b.parts.map((p) => p.ok ? (
              <div key={p.id} className="ln"><span>{p.label}</span><span>{lei2(p.amount)}</span></div>
            ) : null)}
            <div className="ln"><span>{t("Comision platformă", "Platform commission")} {num1(commissionPct)}%</span><span>{lei2(b.commission)}</span></div>
            <hr />
            <div className="art"><span>{t("Artiști, sală, producție", "Artists, venue, production")}</span><span>{b.stage == null ? "—" : lei2(b.stage)}</span></div>
            <div className="tot"><span>TOTAL</span><span>{money(price, cur, true).toUpperCase()}</span></div>
            <div className="bc" />
            <small>{t(`Cote valabile la ${dateRo(today())} · calculat de HubStage din legislația în vigoare`, `Rates valid on ${dateRo(today())} · calculated by HubStage from the law in force`)}</small>
          </div>

          <div className="r">
            <div className="big">{t("Biletul tău", "Your ticket")}<small>{event.name}</small></div>
            <p className="lead">
              {t("Din biletul tău, ", "From your ticket, ")}<b style={{ color: "var(--t)" }}>{money(artists, cur, true)}</b>
              {t(" ajung direct la compozitorii, interpreții și producătorii muzicii, prin organismele lor de drepturi. Restul taxelor merg la stat și la fondurile culturale, iar ce rămâne plătește scena: artiștii, sala, producția.",
                " goes straight to the music's composers, performers and producers, through their rights societies. The other taxes go to the state and cultural funds, and what's left pays for the show: the artists, the venue, the production.")}
            </p>
            <div className="panel">
              <h3>{t("De unde vin cotele", "Where the rates come from")}</h3>
              <p className="s" style={{ marginTop: 6 }}>
                {t("Fiecare cotă de pe chitanță e luată din textul oficial al legii sau al metodologiei în vigoare (Portal Legislativ), cu articolul și citatul exact. Organizatorul nu le poate modifica.",
                  "Every rate on this receipt is taken from the official text of the law or methodology in force (Portal Legislativ), with the exact article and quote. The organizer can't change them.")}
              </p>
            </div>
            <p className="sub" style={{ marginTop: 18 }}>{t("Chitanță publicată de organizator prin HubStage.", "Receipt published by the organizer through HubStage.")}</p>
          </div>
        </div>
      </div>
    </>
  );
}
