import Link from "next/link";
import { delta, type PeriodStats } from "@/server/calc/perioade";
import { dayMonth, lei, lei2 } from "./format";

// Comparația pe perioade (Tablou și Evenimente): perioada aleasă față de cea anterioară de aceeași lungime.
const KINDS: [string, string][] = [["7", "7 zile"], ["30", "30 de zile"], ["luna", "Luna asta"], ["90", "90 de zile"]];

function D({ now, before, money }: { now: number; before: number; money?: boolean }) {
  const d = delta(now, before);
  if (d == null) return <span className="pc-d">{now ? "nou" : "—"}</span>;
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
    ["Încasări", cur.gross, prev.gross, (n) => `${lei(Math.round(n))} lei`],
    ["Bilete", cur.tickets, prev.tickets, (n) => lei(n)],
    ["Preț mediu", cur.avgPrice, prev.avgPrice, (n) => `${lei2(n)} lei`],
    ["Pe zi, în medie", cur.perDay, prev.perDay, (n) => `${lei(Math.round(n))} lei`],
  ];
  const groups: [string, Record<string, { gross: number; tickets: number; name?: string }>, Record<string, { gross: number; tickets: number; name?: string }>][] = [
    ["Canal", cur.byPlatform, prev.byPlatform],
    ...(names ? [["Eveniment", cur.byEvent, prev.byEvent] as [string, typeof cur.byEvent, typeof prev.byEvent]] : [["Categorie", cur.byCategory, prev.byCategory] as [string, typeof cur.byCategory, typeof prev.byCategory]]),
  ];
  const label = (p: { from: string; to: string }) => `${dayMonth(p.from)} – ${dayMonth(p.to)}`;
  return (
    <div className="panel pc" id="perioade">
      <div className="ph2">
        <h3>Comparație pe perioade</h3>
        <div className="r">
          <div className="seg">{KINDS.map(([k, l]) => <Link key={k} scroll={false} href={href({ per: k, de: undefined, pana: undefined })} className={kind === k ? "on" : undefined}>{l}</Link>)}</div>
          <form method="get" className="pc-custom">
            {Object.entries(hidden).map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />)}
            <input type="hidden" name="per" value="custom" />
            <input type="date" name="de" defaultValue={kind === "custom" ? cur.period.from : ""} aria-label="De la" required />
            <input type="date" name="pana" defaultValue={kind === "custom" ? cur.period.to : ""} aria-label="Până la" required />
            <button className="btn sm">Compară</button>
          </form>
        </div>
      </div>
      <p className="sub">{label(cur.period)} față de {label(prev.period)} ({cur.days} {cur.days === 1 ? "zi" : "zile"} fiecare){cur.best ? ` · cea mai bună zi: ${dayMonth(cur.best.day)}, ${lei(Math.round(cur.best.gross))} lei` : ""}</p>
      {next && next.tickets > 0 ? <p className="sub">Următoarele {next.days} zile, după prognoză: ~{lei(Math.round(next.tickets))} bilete, ~{lei(Math.round(next.gross))} lei <D now={next.tickets} before={cur.tickets} /> față de perioada aleasă.</p> : null}
      <div className="pc-k">
        {rows.map(([l, a, b, f]) => <div key={l}><span>{l}</span><b>{f(a)}</b><em>înainte {f(b)} <D now={a} before={b} /></em></div>)}
      </div>
      <div className="pc-g">
        {groups.map(([title, a, b]) => {
          const keys = [...new Set([...Object.keys(a), ...Object.keys(b)])].sort((x, y) => (a[y]?.gross ?? 0) - (a[x]?.gross ?? 0));
          return (
            <table key={title} className="dt">
              <thead><tr><th className="l">{title}</th><th>Încasări</th><th>Înainte</th><th>Δ</th><th>Bilete</th></tr></thead>
              <tbody>
                {keys.map((k) => (
                  <tr key={k}>
                    <td className="l">{names ? (title === "Eveniment" ? names[k] ?? k : a[k]?.name ?? b[k]?.name ?? k) : a[k]?.name ?? b[k]?.name ?? k}</td>
                    <td>{lei(Math.round(a[k]?.gross ?? 0))}</td><td>{lei(Math.round(b[k]?.gross ?? 0))}</td>
                    <td><D now={a[k]?.gross ?? 0} before={b[k]?.gross ?? 0} /></td><td>{lei(a[k]?.tickets ?? 0)}</td>
                  </tr>
                ))}
                {!keys.length ? <tr><td className="l sub" colSpan={5}>Nicio vânzare în perioadele alese.</td></tr> : null}
              </tbody>
            </table>
          );
        })}
      </div>
      {cur.foreignLines || prev.foreignLines ? <p className="sub">Vânzările în valută sunt numărate la bilete, dar nu intră în sumele în lei.</p> : null}
    </div>
  );
}
