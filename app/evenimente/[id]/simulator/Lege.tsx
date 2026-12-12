import Link from "next/link";
import type { EventRow } from "@/server/events";
import { compare, editableRules, parseOwn, portfolio, scenarios, type ScenarioDef } from "@/server/calc/scenarii";
import { lei, lei2, signed } from "@/components/format";
import { PrintButton } from "./PrintButton";

// „Dacă se schimbă legea”: aceleași declarații, cu regulile de azi și cu valorile scenariului ales.
type SP = Record<string, string | string[] | undefined>;

export function Lege({ event, sp }: { event: EventRow; sp: SP }) {
  const list = scenarios();
  const sid = typeof sp.s === "string" ? sp.s : list[0].id;
  // Scenariul propriu: câmpurile r.<regulă> (procent sau f<lei pe bilet>).
  const own = Object.entries(sp).filter(([k, v]) => k.startsWith("r.") && typeof v === "string" && v.trim() !== "").map(([k, v]) => `${k.slice(2)}:${String(v).trim().replace(/\s*lei$/i, "").replace(/^(\d+(?:[.,]\d+)?)\s*f$/, "f$1")}`).join("|");
  const def: ScenarioDef = sid === "propriu"
    ? { id: "propriu", titlu: "Scenariul tău", scurt: "cotele alese de tine", stare: "scenariu propriu", tip: "propriu", overrides: parseOwn(own), surse: [] }
    : list.find((x) => x.id === sid) ?? list[0];
  const passes = typeof sp.ab === "string" ? sp.ab.split("|").filter(Boolean) : undefined;
  const d = compare(event, { overrides: def.overrides }, passes);
  const pf = portfolio({ overrides: def.overrides });
  const avg = d.tickets ? d.gross / d.tickets : 0;
  const perNow = d.tickets ? d.now / d.tickets : 0, perThen = d.tickets ? d.then / d.tickets : 0;
  const rules = editableRules(event.kind);
  const stampRelevant = Object.keys(def.overrides).some((k) => k.startsWith("timbru.muzical"));
  const changed = d.lines.filter((l) => l.now != null && l.then != null && Math.abs(l.now - l.then) > 0.5);
  const link = (o: Record<string, string | undefined>) => {
    const u = new URLSearchParams({ mod: "lege" });
    for (const [k, v] of Object.entries({ s: sid, ...o })) if (v) u.set(k, v);
    return `?${u}`;
  };

  return (
    <div className="lege">
      <div className="lg-top">
        <div className="seg">
          {list.map((x) => <Link key={x.id} href={link({ s: x.id })} scroll={false} className={def.id === x.id ? "on" : undefined}>{x.titlu.split(":")[0]}</Link>)}
          <Link href={link({ s: "propriu" })} scroll={false} className={def.id === "propriu" ? "on" : undefined}>Scenariul tău</Link>
        </div>
        <PrintButton />
      </div>

      <div className="lg-hero">
        <div>
          <span className="tag">{def.tip === "proiect" ? "proiect de lege" : def.tip === "ipoteza" ? "ipoteză" : "scenariul tău"}</span>
          <h2>{def.titlu}</h2>
          <p className="sub">{def.scurt} · {def.stare}</p>
        </div>
        <div className="big-n">
          {d.affected ? (
            <>
              <span className="sub">{d.saved >= 0 ? "Ai plăti mai puțin cu" : "Ai plăti mai mult cu"}</span>
              <b style={{ color: d.saved >= 0 ? "var(--ok)" : "var(--bad)" }}>{lei(Math.round(Math.abs(d.saved)))} lei</b>
              <span className="sub">la {event.name}, din {lei(d.tickets)} bilete vândute până acum</span>
            </>
          ) : (
            <>
              <b className="none">{d.pending ? "Încă nu se poate compara" : "Nu te afectează"}</b>
              <span className="sub">{d.pending ? `${d.pending} declarații sunt încă în pregătire pentru ${event.name}; comparația apare când sunt gata.` : stampRelevant ? `timbrul muzical se aplică doar concertelor și festivalurilor; ${event.name} e ${event.kind ?? "alt tip"}.` : "cotele schimbate nu se aplică acestui eveniment."}</span>
            </>
          )}
        </div>
      </div>

      {d.tickets ? (
        <div className="panel">
          <div className="ph2"><h3>Din biletul mediu de {lei2(avg)} lei</h3><div className="r"><span className="sub">taxe și contribuții pe bilet, azi și cu scenariul</span></div></div>
          <div className="tk">
            {[["Azi", perNow], [def.id === "propriu" ? "Scenariul tău" : def.titlu.split(":")[0], perThen]].map(([label, per]) => (
              <div key={String(label)} className="tk-row">
                <span>{label}</span>
                <div className="tk-bar"><i style={{ width: `${Math.min(100, ((per as number) / avg) * 100)}%` }} /><em style={{ left: `${Math.min(100, ((per as number) / avg) * 100)}%` }}>{lei2(per as number)} lei · {Math.round(((per as number) / avg) * 100)}%</em></div>
              </div>
            ))}
          </div>
        </div>
      ) : null}

      <div className="g2l">
        <div className="panel">
          <div className="ph2"><h3>Declarațiile evenimentului</h3></div>
          <table className="dt">
            <thead><tr><th className="l">Declarație</th><th>Azi</th><th>Cu scenariul</th><th>Diferență</th></tr></thead>
            <tbody>
              {d.lines.filter((l) => (l.now ?? 0) > 0.5 || (l.then ?? 0) > 0.5 || l.now == null || l.then == null).map((l) => {
                const diff = l.now != null && l.then != null ? l.then - l.now : null;
                return (
                  <tr key={l.id} className={diff && Math.abs(diff) > 0.5 ? "sel" : undefined}>
                    <td className="l">{l.label}{diff && Math.abs(diff) > 0.5 && l.formulaThen ? <span className="sub2">{l.formulaThen}</span> : null}</td>
                    <td>{l.now == null ? "—" : lei(Math.round(l.now))}</td>
                    <td>{l.then == null ? "—" : lei(Math.round(l.then))}</td>
                    <td style={{ color: diff == null || Math.abs(diff) < 0.5 ? "var(--m)" : diff < 0 ? "var(--ok)" : "var(--bad)" }}>{diff == null ? "—" : Math.abs(diff) < 0.5 ? "0" : signed(Math.round(diff))}</td>
                  </tr>
                );
              })}
              <tr><td className="l"><b>Total</b></td><td><b>{lei(Math.round(d.now))}</b></td><td><b>{lei(Math.round(d.then))}</b></td><td><b style={{ color: d.saved >= 0 ? "var(--ok)" : "var(--bad)" }}>{signed(-Math.round(d.saved))}</b></td></tr>
            </tbody>
          </table>
          {stampRelevant && d.affected && d.categories.length ? (
            <form className="ab" method="get">
              <input type="hidden" name="mod" value="lege" /><input type="hidden" name="s" value={sid} />
              <span className="sub">Ce categorii sunt abonamente (sumă fixă diferită):</span>
              {d.categories.map((c) => <label key={c.name}><input type="checkbox" name="abx" value={c.name} defaultChecked={c.pass} />{c.name}</label>)}
              <button className="btn sm">Recalculează</button>
            </form>
          ) : null}
        </div>

        <div className="panel">
          <div className="ph2"><h3>Pe toate evenimentele</h3><div className="r"><span className="tag">{pf.rows.length}</span></div></div>
          <div className="pf-big"><b style={{ color: pf.saved >= 0 ? "var(--ok)" : "var(--bad)" }}>{signed(Math.round(pf.saved))} lei</b><span className="sub">din {lei(pf.tickets)} bilete, {lei(Math.round(pf.gross))} lei încasări</span></div>
          <table className="dt">
            <tbody>
              {[...pf.rows].sort((a, b) => b.d.saved - a.d.saved).map((x) => (
                <tr key={x.e.id}><td className="l">{x.e.name}<span className="sub2">{x.e.kind}</span></td><td style={{ color: x.d.affected ? (x.d.saved >= 0 ? "var(--ok)" : "var(--bad)") : "var(--m)" }}>{x.d.affected ? `${signed(Math.round(x.d.saved))} lei` : "neafectat"}</td></tr>
              ))}
            </tbody>
          </table>
          {pf.tickets ? <p className="sub" style={{ marginTop: 8 }}>În medie {lei2(pf.saved / pf.tickets)} lei pe bilet. Pe 1 milion de bilete pe an: ~{lei(Math.round((pf.saved / pf.tickets) * 1_000_000))} lei rămași în industrie.</p> : null}
        </div>
      </div>

      {def.id === "propriu" ? (
        <form className="panel own" method="get">
          <input type="hidden" name="mod" value="lege" /><input type="hidden" name="s" value="propriu" />
          <div className="ph2"><h3>Alege tu cotele</h3><div className="r"><span className="sub">procent (ex. 3) sau sumă fixă pe bilet (ex. f2)</span></div></div>
          <div className="own-grid">
            {rules.map((r) => (
              <label key={r.ruleId}>
                <span>{r.label}</span>
                <input name={`r.${r.ruleId}`} defaultValue={typeof sp[`r.${r.ruleId}`] === "string" ? String(sp[`r.${r.ruleId}`]) : ""}
                  placeholder={r.value.lei_per_bilet != null ? `azi f${r.value.lei_per_bilet}` : `azi ${r.value.procent ?? r.value.procent_max ?? "—"}%`} />
              </label>
            ))}
          </div>
          <button className="btn">Calculează</button>
          <p className="sub" style={{ marginTop: 8 }}>Linkul paginii păstrează scenariul: îl poți trimite partenerilor sau asociației.</p>
        </form>
      ) : null}

      <div className="panel src">
        <div className="ph2"><h3>De unde vine scenariul</h3></div>
        {def.surse.length ? <ul>{def.surse.map((s) => <li key={s.url}><a href={s.url} target="_blank" rel="noreferrer">{s.titlu}</a></li>)}</ul> : <p className="sub">{def.tip === "propriu" ? "Cotele le-ai ales tu." : "Ipoteză de lucru, fără sursă oficială."}</p>}
        <p className="sub">Scenariile nu schimbă declarațiile și depunerile: acolo se aplică doar legea în vigoare, din textul oficial. Când o lege trece, intră în reguli prin aceeași verificare.</p>
        {changed.length ? <p className="sub">Se schimbă: {changed.map((l) => l.label).join(", ")}.</p> : null}
        {d.pending ? <p className="sub">{d.pending} declarații ale evenimentului sunt încă în pregătire și nu intră în comparație.</p> : null}
      </div>
    </div>
  );
}
