import Link from "next/link";
import { delta, type PeriodStats } from "@/server/calc/perioade";
import { dayMonth, lei, lei2, money as fmtMoney } from "./format";
import { plural, t } from "@/i18n";

// Comparația pe perioade (Tablou și Evenimente): perioada aleasă față de cea anterioară de aceeași lungime.
const KINDS = (): [string, string][] => [["7", t("7 zile", "7 days")], ["30", t("30 de zile", "30 days")], ["luna", t("Luna asta", "This month")], ["90", t("90 de zile", "90 days")]];

function D({ now, before, money }: { now: number; before: number; money?: boolean }) {
  const d = delta(now, before);
  if (d == null) return <span className="pc-d">{now ? t("nou", "new") : "—"}</span>;
  return <span className={`pc-d ${d >= 0 ? "up" : "dn"}`}>{d >= 0 ? "+" : "−"}{Math.abs(Math.round(d))}%{money ? "" : ""}</span>;
}

export function PeriodCompare({ cur, prev, kind, href, names, hidden = {}, next }: {
  cur: PeriodStats; prev: PeriodStats; kind: string;
  /** Linkul pentru alt tip de perioadă (păstrează restul parametrilor paginii). */
  href: (o: Record<string, string | undefined>) => string;
  /** Pe mai multe evenimente: numele lor, ca să apară defalcarea pe eveniment. */
  names?: Record<string, string>; hidden?: Record<string, string>;
  /** Prognoza pentru perioada următoare de aceeași lungime (din aceeași prognoză ca graficul de ritm). */
  next?: { days: number; tickets: number; gross: number } | null;
}) {
  const rows: [string, number, number, (n: number) => string][] = [
    [t("Încasări", "Revenue"), cur.gross, prev.gross, (n) => fmtMoney(Math.round(n))],
    [t("Bilete", "Tickets"), cur.tickets, prev.tickets, (n) => lei(n)],
    [t("Preț mediu", "Average price"), cur.avgPrice, prev.avgPrice, (n) => fmtMoney(n, "RON", true)],
    [t("Pe zi, în medie", "Per day, on average"), cur.perDay, prev.perDay, (n) => fmtMoney(Math.round(n))],
  ];
  type G = Record<string, { gross: number; tickets: number; name?: string }>;
  const groups: [key: string, title: string, a: G, b: G][] = [
    ["canal", t("Canal", "Channel"), cur.byPlatform, prev.byPlatform],
    names ? ["eveniment", t("Eveniment", "Event"), cur.byEvent, prev.byEvent] : ["categorie", t("Categorie", "Category"), cur.byCategory, prev.byCategory],
  ];
  const label = (p: { from: string; to: string }) => `${dayMonth(p.from)} – ${dayMonth(p.to)}`;
  return (
    <div className="panel pc" id="perioade">
      <div className="ph2">
        <h3>{t("Comparație pe perioade", "Period comparison")}</h3>
        <div className="r">
          <div className="seg">{KINDS().map(([k, l]) => <Link key={k} scroll={false} href={href({ per: k, de: undefined, pana: undefined })} className={kind === k ? "on" : undefined}>{l}</Link>)}</div>
          <form method="get" className="pc-custom">
            {Object.entries(hidden).map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />)}
            <input type="hidden" name="per" value="custom" />
            <input type="date" name="de" defaultValue={kind === "custom" ? cur.period.from : ""} aria-label={t("De la", "From")} required />
            <input type="date" name="pana" defaultValue={kind === "custom" ? cur.period.to : ""} aria-label={t("Până la", "To")} required />
            <button className="btn sm">{t("Compară", "Compare")}</button>
          </form>
        </div>
      </div>
      <p className="sub">{t(`${label(cur.period)} față de ${label(prev.period)}`, `${label(cur.period)} vs ${label(prev.period)}`)} ({cur.days} {plural(cur.days, ["zi", "zile"], ["day", "days"])} {t("fiecare", "each")}){cur.best ? t(` · cea mai bună zi: ${dayMonth(cur.best.day)}, ${fmtMoney(Math.round(cur.best.gross))}`, ` · best day: ${dayMonth(cur.best.day)}, ${fmtMoney(Math.round(cur.best.gross))}`) : ""}</p>
      {next && next.tickets > 0 ? <p className="sub">{t(`Următoarele ${next.days} zile, după prognoză: ~${lei(Math.round(next.tickets))} bilete, ~${fmtMoney(Math.round(next.gross))}`, `Next ${next.days} days, forecast: ~${lei(Math.round(next.tickets))} tickets, ~${fmtMoney(Math.round(next.gross))}`)} <D now={next.tickets} before={cur.tickets} /> {t("față de perioada aleasă.", "vs the chosen period.")}</p> : null}
      <div className="pc-k">
        {rows.map(([l, a, b, f]) => <div key={l}><span>{l}</span><b>{f(a)}</b><em>{t("înainte", "before")} {f(b)} <D now={a} before={b} /></em></div>)}
      </div>
      <div className="pc-g">
        {groups.map(([gk, title, a, b]) => {
          const keys = [...new Set([...Object.keys(a), ...Object.keys(b)])].sort((x, y) => (a[y]?.gross ?? 0) - (a[x]?.gross ?? 0));
          return (
            <table key={gk} className="dt">
              <thead><tr><th className="l">{title}</th><th>{t("Încasări", "Revenue")}</th><th>{t("Înainte", "Before")}</th><th>Δ</th><th>{t("Bilete", "Tickets")}</th></tr></thead>
              <tbody>
                {keys.map((k) => (
                  <tr key={k}>
                    <td className="l">{names ? (gk === "eveniment" ? names[k] ?? k : a[k]?.name ?? b[k]?.name ?? k) : a[k]?.name ?? b[k]?.name ?? k}</td>
                    <td>{lei(Math.round(a[k]?.gross ?? 0))}</td><td>{lei(Math.round(b[k]?.gross ?? 0))}</td>
                    <td><D now={a[k]?.gross ?? 0} before={b[k]?.gross ?? 0} /></td><td>{lei(a[k]?.tickets ?? 0)}</td>
                  </tr>
                ))}
                {!keys.length ? <tr><td className="l sub" colSpan={5}>{t("Nicio vânzare în perioadele alese.", "No sales in the chosen periods.")}</td></tr> : null}
              </tbody>
            </table>
          );
        })}
      </div>
      {cur.foreignLines || prev.foreignLines ? <p className="sub">{t("Vânzările în valută sunt numărate la bilete, dar nu intră în sumele în lei.", "Foreign-currency sales count towards tickets but not towards the RON amounts.")}</p> : null}
    </div>
  );
}
