import Link from "next/link";
import { notFound } from "next/navigation";
import "../../../styles/pages/chitanta.css";
import { getEvent } from "@/server/events";
import { computeDeclarations } from "@/server/calc/declaratii";
import { ticketBreakdown } from "@/server/calc/bilet";
import { metaOf } from "@/server/calc/sales";
import { today } from "@/server/legal/rules";
import { validToken } from "@/server/public-link";
import { dateRo, lei, lei2, num1 } from "@/components/format";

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

  return (
    <>
      <style>{`:root{--accent:${accent}}`}</style>
      <div className="wrap pg-chitanta" style={{ paddingTop: 30, paddingBottom: 40 }}>
        {cats.length > 1 ? (
          <div className="toolbar">
            <div className="seg">
              {cats.map((c) => <Link key={c.name} href={`?cat=${encodeURIComponent(c.name)}`} className={c === chosen ? "on" : undefined}>{c.name} · {lei(c.price)} lei</Link>)}
            </div>
          </div>
        ) : null}
        <div className="lay">
          <div className="rc">
            <h2>Unde merg cei {lei(price)} de lei ai tăi</h2>
            <div className="ev">{[event.name, event.venue].filter(Boolean).join(" · ").toUpperCase()}<br />{dateRo(event.starts_at)} · {chosen.name.toUpperCase()}</div>
            <hr />
            {b.parts.map((p) => p.ok ? (
              <div key={p.id} className="ln"><span>{p.label}</span><span>{lei2(p.amount)}</span></div>
            ) : null)}
            <div className="ln"><span>Comision platformă {num1(commissionPct)}%</span><span>{lei2(b.commission)}</span></div>
            <hr />
            <div className="art"><span>Artiști, sală, producție</span><span>{b.stage == null ? "—" : lei2(b.stage)}</span></div>
            <div className="tot"><span>TOTAL</span><span>{lei2(price)} LEI</span></div>
            <div className="bc" />
            <small>Cote valabile la {dateRo(today())} · calculat de HubStage din legislația în vigoare</small>
          </div>

          <div className="r">
            <div className="big">Biletul tău<small>{event.name}</small></div>
            <p className="lead">
              Din biletul tău, <b style={{ color: "var(--t)" }}>{lei2(artists)} lei</b> ajung direct la compozitorii, interpreții și producătorii muzicii,
              prin organismele lor de drepturi. Restul taxelor merg la stat și la fondurile culturale, iar ce rămâne plătește scena: artiștii, sala, producția.
            </p>
            <div className="panel">
              <h3>De unde vin cotele</h3>
              <p className="s" style={{ marginTop: 6 }}>
                Fiecare cotă de pe chitanță e luată din textul oficial al legii sau al metodologiei în vigoare (Portal Legislativ), cu articolul și citatul exact.
                Organizatorul nu le poate modifica.
              </p>
            </div>
            <p className="sub" style={{ marginTop: 18 }}>Chitanță publicată de organizator prin HubStage.</p>
          </div>
        </div>
      </div>
    </>
  );
}
