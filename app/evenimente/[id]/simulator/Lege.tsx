import Link from "next/link";
import type { EventRow } from "@/server/events";
import { compare, editableRules, parseOwn, portfolio, scenarios, type ScenarioDef } from "@/server/calc/scenarii";
import { lei, lei2, money, signed } from "@/components/format";
import { t } from "@/i18n";
import { PrintButton } from "./PrintButton";

// „Dacă se schimbă legea”: aceleași declarații, cu regulile de azi și cu valorile scenariului ales.
type SP = Record<string, string | string[] | undefined>;

export function Lege({ event, sp }: { event: EventRow; sp: SP }) {
  const list = scenarios();
  const sid = typeof sp.s === "string" ? sp.s : list[0].id;
  // Scenariul propriu: câmpurile r.<regulă> (procent sau f<lei pe bilet>).
  const own = Object.entries(sp).filter(([k, v]) => k.startsWith("r.") && typeof v === "string" && v.trim() !== "").map(([k, v]) => `${k.slice(2)}:${String(v).trim().replace(/\s*lei$/i, "").replace(/^(\d+(?:[.,]\d+)?)\s*f$/, "f$1")}`).join("|");
  const def: ScenarioDef = sid === "propriu"
    ? { id: "propriu", titlu: t("Scenariul tău", "Your scenario"), scurt: t("cotele alese de tine", "rates you chose"), stare: t("scenariu propriu", "your own scenario"), tip: "propriu", overrides: parseOwn(own), surse: [] }
    : list.find((x) => x.id === sid) ?? list[0];
  const passes = typeof sp.ab === "string" ? sp.ab.split("|").filter(Boolean) : undefined;
  const d = compare(event, { overrides: def.overrides }, passes);
  const pf = portfolio({ overrides: def.overrides }, event.owner_id ?? null);
  const avg = d.tickets ? d.gross / d.tickets : 0;
  const perNow = d.tickets ? d.now / d.tickets : 0, perThen = d.tickets ? d.then / d.tickets : 0;
  const rules = editableRules(event.kind);
  const stampRelevant = Object.keys(def.overrides).some((k) => k.startsWith("timbru.muzical"));
  const changed = d.lines.filter((l) => l.now != null && l.then != null && Math.abs(l.now - l.then) > 0.5);
  const link = (o: Record<string, string | undefined>) => {
    const u = new URLSearchParams();
    for (const [k, v] of Object.entries({ s: sid, ...o })) if (v) u.set(k, v);
    return `?${u}`;
  };

  return (
    <div className="lege">
      <div className="lg-top">
        <div className="seg">
          {list.map((x) => <Link key={x.id} href={link({ s: x.id })} scroll={false} className={def.id === x.id ? "on" : undefined}>{x.titlu.split(":")[0]}</Link>)}
          <Link href={link({ s: "propriu" })} scroll={false} className={def.id === "propriu" ? "on" : undefined}>{t("Scenariul tău", "Your scenario")}</Link>
        </div>
        <PrintButton />
      </div>

      <div className="lg-hero">
        <div>
          <span className="tag">{def.tip === "proiect" ? t("proiect de lege", "bill") : def.tip === "ipoteza" ? t("ipoteză", "hypothesis") : t("scenariul tău", "your scenario")}</span>
          <h2>{def.titlu}</h2>
          <p className="sub">{def.scurt} · {def.stare}</p>
        </div>
        <div className="big-n">
          {d.affected ? (
            <>
              <span className="sub">{d.saved >= 0 ? t("Ai plăti mai puțin cu", "You'd pay less by") : t("Ai plăti mai mult cu", "You'd pay more by")}</span>
              <b style={{ color: d.saved >= 0 ? "var(--ok)" : "var(--bad)" }}>{money(Math.round(Math.abs(d.saved)))}</b>
              <span className="sub">{t(`la ${event.name}, din ${lei(d.tickets)} bilete vândute până acum`, `for ${event.name}, from ${lei(d.tickets)} tickets sold so far`)}</span>
            </>
          ) : (
            <>
              <b className="none">{d.pending ? t("Încă nu se poate compara", "Can't compare yet") : t("Nu te afectează", "Doesn't affect you")}</b>
              <span className="sub">{d.pending ? t(`${d.pending} declarații sunt încă în pregătire pentru ${event.name}; comparația apare când sunt gata.`, `${d.pending} declarations for ${event.name} are still being prepared; the comparison appears when they're ready.`) : stampRelevant ? t(`timbrul muzical se aplică doar concertelor și festivalurilor; ${event.name} e ${event.kind ?? "alt tip"}.`, `the music stamp only applies to concerts and festivals; ${event.name} is a ${event.kind ?? "different type of event"}.`) : t("cotele schimbate nu se aplică acestui eveniment.", "the changed rates don't apply to this event.")}</span>
            </>
          )}
        </div>
      </div>

      {d.tickets ? (
        <div className="panel">
          <div className="ph2"><h3>{t(`Din biletul mediu de ${money(avg, "RON", true)}`, `From the average ${money(avg, "RON", true)} ticket`)}</h3><div className="r"><span className="sub">{t("taxe și contribuții pe bilet, azi și cu scenariul", "taxes and contributions per ticket, today and with the scenario")}</span></div></div>
          <div className="tk">
            {[[t("Azi", "Today"), perNow], [def.id === "propriu" ? t("Scenariul tău", "Your scenario") : def.titlu.split(":")[0], perThen]].map(([label, per]) => (
              <div key={String(label)} className="tk-row">
                <span>{label}</span>
                <div className="tk-bar"><i style={{ width: `${Math.min(100, ((per as number) / avg) * 100)}%` }} /><em style={{ left: `${Math.min(100, ((per as number) / avg) * 100)}%` }}>{money(per as number, "RON", true)} · {Math.round(((per as number) / avg) * 100)}%</em></div>
              </div>
            ))}
          </div>
        </div>
      ) : null}

      <div className="g2l">
        <div className="panel">
          <div className="ph2"><h3>{t("Declarațiile evenimentului", "The event's declarations")}</h3></div>
          <table className="dt">
            <thead><tr><th className="l">{t("Declarație", "Declaration")}</th><th>{t("Azi", "Today")}</th><th>{t("Cu scenariul", "With scenario")}</th><th>{t("Diferență", "Difference")}</th></tr></thead>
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
              <span className="sub">{t("Ce categorii sunt abonamente (sumă fixă diferită):", "Which categories are passes (different fixed amount):")}</span>
              {d.categories.map((c) => <label key={c.name}><input type="checkbox" name="abx" value={c.name} defaultChecked={c.pass} />{c.name}</label>)}
              <button className="btn sm">{t("Recalculează", "Recalculate")}</button>
            </form>
          ) : null}
        </div>

        <div className="panel">
          <div className="ph2"><h3>{t("Pe toate evenimentele", "Across all events")}</h3><div className="r"><span className="tag">{pf.rows.length}</span></div></div>
          <div className="pf-big"><b style={{ color: pf.saved >= 0 ? "var(--ok)" : "var(--bad)" }}>{signed(Math.round(pf.saved))} {t("lei", "RON")}</b><span className="sub">{t(`din ${lei(pf.tickets)} bilete, ${money(Math.round(pf.gross))} încasări`, `from ${lei(pf.tickets)} tickets, ${money(Math.round(pf.gross))} revenue`)}</span></div>
          <table className="dt">
            <tbody>
              {[...pf.rows].sort((a, b) => b.d.saved - a.d.saved).map((x) => (
                <tr key={x.e.id}><td className="l">{x.e.name}<span className="sub2">{x.e.kind}</span></td><td style={{ color: x.d.affected ? (x.d.saved >= 0 ? "var(--ok)" : "var(--bad)") : "var(--m)" }}>{x.d.affected ? `${signed(Math.round(x.d.saved))} ${t("lei", "RON")}` : t("neafectat", "not affected")}</td></tr>
              ))}
            </tbody>
          </table>
          {pf.tickets ? <p className="sub" style={{ marginTop: 8 }}>{t(`În medie ${money(pf.saved / pf.tickets, "RON", true)} pe bilet. Pe 1 milion de bilete pe an: ~${money(Math.round((pf.saved / pf.tickets) * 1_000_000))} rămași în industrie.`, `On average ${money(pf.saved / pf.tickets, "RON", true)} per ticket. On 1 million tickets a year: ~${money(Math.round((pf.saved / pf.tickets) * 1_000_000))} staying in the industry.`)}</p> : null}
        </div>
      </div>

      {def.id === "propriu" ? (
        <form className="panel own" method="get">
          <input type="hidden" name="mod" value="lege" /><input type="hidden" name="s" value="propriu" />
          <div className="ph2"><h3>{t("Alege tu cotele", "Pick the rates")}</h3><div className="r"><span className="sub">{t("procent (ex. 3) sau sumă fixă pe bilet (ex. f2)", "a percentage (e.g. 3) or a fixed amount per ticket (e.g. f2)")}</span></div></div>
          <div className="own-grid">
            {rules.map((r) => (
              <label key={r.ruleId}>
                <span>{r.label}</span>
                <input name={`r.${r.ruleId}`} defaultValue={typeof sp[`r.${r.ruleId}`] === "string" ? String(sp[`r.${r.ruleId}`]) : ""}
                  placeholder={r.value.lei_per_bilet != null ? `${t("azi", "today")} f${r.value.lei_per_bilet}` : `${t("azi", "today")} ${r.value.procent ?? r.value.procent_max ?? "—"}%`} />
              </label>
            ))}
          </div>
          <button className="btn">{t("Calculează", "Calculate")}</button>
          <p className="sub" style={{ marginTop: 8 }}>{t("Linkul paginii păstrează scenariul: îl poți trimite partenerilor sau asociației.", "The page link keeps the scenario: you can send it to partners or your association.")}</p>
        </form>
      ) : null}

      <div className="panel src">
        <div className="ph2"><h3>{t("De unde vine scenariul", "Where the scenario comes from")}</h3></div>
        {def.surse.length ? <ul>{def.surse.map((s) => <li key={s.url}><a href={s.url} target="_blank" rel="noreferrer">{s.titlu}</a></li>)}</ul> : <p className="sub">{def.tip === "propriu" ? t("Cotele le-ai ales tu.", "You chose the rates.") : t("Ipoteză de lucru, fără sursă oficială.", "Working hypothesis, no official source.")}</p>}
        <p className="sub">{t("Scenariile nu schimbă declarațiile și depunerile: acolo se aplică doar legea în vigoare, din textul oficial. Când o lege trece, intră în reguli prin aceeași verificare.", "Scenarios don't change your declarations or filings: those only use the law in force, from the official text. When a law passes, it enters the rules through the same check.")}</p>
        {changed.length ? <p className="sub">{t("Se schimbă", "Changes")}: {changed.map((l) => l.label).join(", ")}.</p> : null}
        {d.pending ? <p className="sub">{t(`${d.pending} declarații ale evenimentului sunt încă în pregătire și nu intră în comparație.`, `${d.pending} of the event's declarations are still being prepared and aren't in the comparison.`)}</p> : null}
      </div>
    </div>
  );
}
