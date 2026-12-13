import { notFound } from "next/navigation";
import "../../../../styles/pages/raport.css";
import { getEvent } from "@/server/events";
import { metaOf, categorySales } from "@/server/calc/sales";
import { computeDeclarations } from "@/server/calc/declaratii";
import { pace } from "@/server/calc/insights";
import { cash } from "@/server/calc/bani";
import { validShare } from "@/server/public-link";
import { today } from "@/server/legal/rules";
import { dateRo, dayMonth, lei, money as fmtMoney } from "@/components/format";
import { t } from "@/i18n";
import { unit } from "@/money";
import { LangSwitch } from "@/components/LangSwitch";

export const dynamic = "force-dynamic";

// Raportul partajat, fără cont. Nivelul decide ce se vede: „bilete” (artiști, agenți: bilete și ritm, fără bani),
// „vanzari” (sponsori, sală: plus încasări și canale), „complet” (co-promotori: plus banii din cont și taxele).
export default async function Raport({ params }: { params: Promise<{ id: string; scope: string; token: string }> }) {
  const { id, scope, token } = await params;
  const e = getEvent(id);
  if (!e || !validShare(id, scope, metaOf(e).share_v ?? 1, token)) notFound();
  const now = today();
  const pc = pace(e, now);
  const cats = categorySales(e);
  const money = scope !== "bilete";
  const rep = money ? computeDeclarations(id, now) : null;
  const c = scope === "complet" ? cash(e, now) : null;
  const accent = /^#[0-9a-f]{6}$/i.test(e.accent) ? e.accent : "#7B5CFF";
  const W = 800, H = 200;
  const first = pc.points[0]?.day ?? now, ev = e.starts_at.slice(0, 10);
  const span = Math.max(1, (Date.parse(ev) - Date.parse(first)) / 86400000);
  const yMax = Math.max(1, pc.capacity, pc.projected) * 1.05;
  const X = (d: string) => 10 + (Math.max(0, (Date.parse(d) - Date.parse(first)) / 86400000) / span) * (W - 20);
  const Y = (v: number) => H - 8 - (v / yMax) * (H - 20);
  const path = (pts: { day: string; t: number }[]) => pts.map((p, i) => `${i ? "L" : "M"}${X(p.day).toFixed(1)},${Y(p.t).toFixed(1)}`).join(" ");

  return (
    <div className="pg-raport" style={{ ["--accent" as string]: accent }}>
      <div className="rh">
        <div className="rt"><span className="tag">{t("raport live", "live report")} · {scope === "bilete" ? t("bilete", "tickets") : scope === "vanzari" ? t("vânzări", "sales") : t("complet", "full")}</span><LangSwitch /></div>
        <h1>{e.name}</h1>
        <p>{[e.venue, e.city].filter(Boolean).join(", ")} · {dateRo(e.starts_at)}</p>
      </div>
      <section className="kp">
        <div><span>{t("Bilete vândute", "Tickets sold")}</span><b>{lei(pc.sold)}{pc.capacity ? <small> / {lei(pc.capacity)}</small> : null}</b><em>{pc.capacity ? t(`${Math.round((pc.sold / pc.capacity) * 100)}% din sală`, `${Math.round((pc.sold / pc.capacity) * 100)}% of capacity`) : ""}</em></div>
        <div><span>{t("Ultimele 7 zile", "Last 7 days")}</span><b>{lei(pc.week.t)}</b><em>{pc.prevWeek.t ? `${pc.week.t >= pc.prevWeek.t ? "+" : "−"}${Math.abs(Math.round(((pc.week.t - pc.prevWeek.t) / pc.prevWeek.t) * 100))}% ${t("față de săptămâna dinainte", "vs the week before")}` : ""}</em></div>
        <div><span>{t("Prognoză la eveniment", "Forecast at the event")}</span><b>{lei(Math.round(pc.projected))}</b><em>{pc.daysLeft ? t(`mai sunt ${pc.daysLeft} zile`, `${pc.daysLeft} days to go`) : t("vânzare încheiată", "sales closed")}</em></div>
        {rep ? <div><span>{t("Încasări brute", "Gross revenue")}</span><b>{lei(Math.round(rep.totals.gross))}<small> {unit("RON")}</small></b><em>{t(`din ${rep.platforms.length} canale`, `from ${rep.platforms.length} channels`)}</em></div> : null}
      </section>
      {pc.points.length > 1 ? (
        <section className="panel">
          <h3>{t("Ritmul vânzărilor", "Sales pace")}</h3>
          <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" role="img" aria-label={t("Bilete vândute cumulat și prognoza", "Cumulative tickets sold and forecast")}>
            {pc.capacity ? <line x1="10" x2={W - 10} y1={Y(pc.capacity)} y2={Y(pc.capacity)} stroke="#635A6C" strokeDasharray="3 4" /> : null}
            <path d={path(pc.points)} fill="none" stroke="var(--accent)" strokeWidth="2.6" />
            {pc.forecast.length ? <path d={path([pc.points[pc.points.length - 1], ...pc.forecast])} fill="none" stroke="var(--accent)" strokeWidth="2" strokeDasharray="5 5" opacity=".7" /> : null}
          </svg>
          <div className="lg"><span>{dayMonth(first)}</span><span>{dayMonth(ev)} · {t("eveniment", "event")}</span></div>
        </section>
      ) : null}
      {cats.length ? (
        <section className="panel">
          <h3>{t("Pe categorii", "By category")}</h3>
          {cats.map((k) => (
            <div key={k.name} className="cat"><span>{k.name}{money ? ` · ${fmtMoney(k.price)}` : ""}</span><b>{lei(k.sold)} / {lei(k.capacity)}</b><i style={{ ["--p" as string]: `${Math.min(100, Math.round((k.sold / Math.max(1, k.capacity)) * 100))}%` }} /></div>
          ))}
        </section>
      ) : null}
      {rep && rep.platforms.length ? (
        <section className="panel">
          <h3>{t("Pe canale", "By channel")}</h3>
          <table><tbody>{rep.platforms.map((p) => <tr key={p.platformId}><td>{p.name}</td><td>{lei(p.tickets)} {t("bilete", "tickets")}</td><td>{fmtMoney(Math.round(p.gross))}</td></tr>)}</tbody></table>
        </section>
      ) : null}
      {c ? (
        <section className="panel">
          <h3>{t("Bani", "Cash")}, {unit("RON")}</h3>
          <div className="kp in">
            <div><span>{t("În cont", "In the bank")}</span><b>{lei(Math.round(c.inBank))}</b></div>
            <div><span>{t("La platforme", "Held by platforms")}</span><b>{lei(Math.round(c.atPlatform))}</b></div>
            <div><span>{t("Taxe și drepturi de plată", "Taxes and royalties due")}</span><b>{lei(Math.round(c.taxesDue))}{c.taxGaps ? "+" : ""}</b></div>
            <div><span>{t("Liber", "Free to spend")}</span><b>{lei(Math.round(c.free))}</b></div>
          </div>
        </section>
      ) : null}
      <footer>{t(`Raport live din HubStage, actualizat ${dateRo(now)}. Cifrele vin din rapoartele confirmate ale tuturor platformelor.`, `Live report from HubStage, updated ${dateRo(now)}. Figures come from every platform's confirmed reports.`)}</footer>
    </div>
  );
}
