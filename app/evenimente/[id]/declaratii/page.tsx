import Link from "next/link";
import "../../../styles/pages/declaratii.css";
import { Header } from "@/components/Header";
import { Provenance, Gap } from "@/components/Provenance";
import { currentUser, isAdmin } from "@/server/session";
import { requireEvent, pill } from "@/server/events";
import { computeDeclarations } from "@/server/calc/declaratii";
import { deadlineFor } from "@/server/calc/termene";
import { today } from "@/server/legal/rules";
import { dateRo, daysBetween, dayMonth, lei, lei2 } from "@/components/format";

export const dynamic = "force-dynamic";

const DAY = 86400000;
const iso = (t: number) => new Date(t).toISOString().slice(0, 10);

export default async function Declaratii({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ f?: string }> }) {
  const { id } = await params;
  const { f } = await searchParams;
  const event = await requireEvent(id);
  const admin = isAdmin(await currentUser());
  const rep = computeDeclarations(id);
  const now = today();
  const deadlines = Object.fromEntries(rep.lines.map((l) => [l.id, deadlineFor(l.id, event)]));
  const filter = f === "calculate" || f === "lipsa" ? f : "toate";
  const shown = rep.lines.filter((l) => filter === "toate" || (filter === "calculate" ? l.ok : !l.ok));
  const ok = rep.lines.filter((l) => l.ok);

  // Împărțirea încasărilor: doar ce e cunoscut; restul e marcat ca „de completat”.
  const tva = rep.lines.find((l) => l.id === "tva");
  const vat = tva?.ok ? tva.amount : null;
  const rights = ok.filter((l) => l.id !== "tva").reduce((a, l) => a + (l.ok ? l.amount : 0), 0);
  const commission = rep.totals.commission;
  const remaining = rep.gaps === 0 ? rep.totals.gross - rep.dueTotal - commission : null;
  const unknown = rep.gaps ? Math.max(0, rep.totals.gross - (vat ?? 0) - rights - commission) : 0;

  // Calendar: de azi până după ultimul termen cunoscut (sau 8 săptămâni).
  const known = rep.lines.flatMap((l) => { const d = deadlines[l.id]; return d.ok ? [{ label: l.label, date: d.date }] : []; });
  // Termen cerut doar pentru declarațiile care se aplică evenimentului (nu și pentru „nu se aplică (concert)”).
  const missing = rep.lines.filter((l) => !deadlines[l.id].ok && !(l.ok && l.formula.startsWith("nu se aplică"))).map((l) => l.label);
  const startT = Date.parse(now) - 11 * DAY;
  const lastT = Math.max(Date.parse(event.starts_at.slice(0, 10)), ...known.map((k) => Date.parse(k.date)), Date.parse(now) + 45 * DAY) + 3 * DAY;
  const span = lastT - startT;
  const x = (d: string) => ((Date.parse(d) - startT) / span) * 100;
  const ticks: string[] = [];
  for (let t = startT; t <= lastT; t += 7 * DAY) ticks.push(iso(t));
  const byDate = new Map<string, string[]>();
  for (const k of known) byDate.set(k.date, [...(byDate.get(k.date) ?? []), k.label]);
  const pins = [
    { date: event.starts_at.slice(0, 10), label: `${dayMonth(event.starts_at)} · evenimentul`, cls: "show" },
    ...[...byDate.entries()].map(([date, labels]) => ({
      date, label: `${labels.join(", ")} · ${dayMonth(date)}`,
      cls: daysBetween(now, date) >= 0 && daysBetween(now, date) <= 8 ? "hot" : "ok",
    })),
  ].sort((a, b) => a.date.localeCompare(b.date));

  return (
    <>
      <Header event={pill(event)} active="declaratii" />
      <div className="wrap pg-declaratii">
        <div className="ph">
          <div>
            <h1>Declarații</h1>
            <p>{rep.lines.length} declarații pentru {event.name}, calculate din vânzările confirmate de pe toate platformele.</p>
          </div>
          <div style={{ textAlign: "right" }}>
            <span className="sub">{rep.gaps ? "De plătit, doar ce se poate calcula" : "De plătit în total"}</span>
            <div className="big" style={{ fontSize: 56, color: "var(--pink)" }}>{rep.dueTotal || !rep.gaps ? `${lei(rep.dueTotal)} lei` : "—"}</div>
          </div>
        </div>
        <div className="toolbar">
          <div className="seg">
            <Link href="?" className={filter === "toate" ? "on" : undefined}>Toate {rep.lines.length}</Link>
            <Link href="?f=calculate" className={filter === "calculate" ? "on" : undefined}>Calculate {ok.length}</Link>
            <Link href="?f=lipsa" className={filter === "lipsa" ? "on" : undefined}>Fără regulă verificată {rep.gaps}</Link>
          </div>
          <span className="sp" />
          {admin ? <Link className="btn ghost" href={`/evenimente/${event.id}/surse`}>Editează regulile</Link> : null}
        </div>

        {rep.gaps > 0 ? (
          <div className="panel" style={{ marginBottom: 18, borderColor: "var(--bad)" }}>
            <h3>{rep.gaps} din {rep.lines.length} declarații nu au încă o regulă verificată</h3>
            <p className="s">
              Nu afișăm sume estimate: fiecare cotă e legată de un citat din textul oficial în vigoare. Echipa HubStage le verifică automat pe textul oficial; apar aici imediat ce sunt confirmate.{admin ? <> <Link href={`/evenimente/${event.id}/surse`} style={{ borderBottom: "1px solid var(--accent)" }}>Surse</Link></> : null}
            </p>
          </div>
        ) : null}

        <div className="split" aria-label="Împărțirea încasărilor">
          {vat ? <i style={{ flex: vat, background: "var(--pink)" }}>TVA {lei(vat)}</i> : null}
          {rights ? <i style={{ flex: rights, background: "var(--lav)" }}>Drepturi și timbre {lei(rights)}</i> : null}
          {commission ? <i style={{ flex: commission, background: "var(--amb)" }}>Comisioane {lei(commission)}</i> : null}
          {remaining != null ? <i style={{ flex: remaining, background: "var(--t)" }}>Rămân la tine {lei(remaining)} lei</i> : null}
          {unknown ? <i className="unk" style={{ flex: unknown }}>Taxe de completat și ce rămâne la tine: {lei(unknown)} lei</i> : null}
        </div>
        <div className="splitleg">
          <span>Din {lei(rep.totals.gross)} lei încasați</span>
          <span>{remaining != null && rep.totals.gross ? `${Math.round((rep.dueTotal / rep.totals.gross) * 100)}% merg la stat și la organisme de gestiune colectivă` : "Ponderea taxelor apare după verificarea regulilor"}</span>
        </div>

        <div className="panel tl">
          <h3>Calendar</h3>
          <div className="track">
            <div className="line" />
            <div className="today" style={{ left: `${x(now)}%` }}><span>azi</span></div>
            {pins.map((p, i) => (
              <div key={p.date + i} className={`pin ${p.cls}${x(p.date) > 85 ? " r" : ""}`} style={{ left: `${x(p.date)}%`, ["--y" as string]: i % 2 ? "92px" : "56px" }}>
                <b>{p.label}</b><s /><i />
              </div>
            ))}
            {ticks.map((t) => <span key={t} className="tick" style={{ left: `${x(t)}%` }}>{dayMonth(t)}</span>)}
          </div>
        </div>
        {missing.length ? <p className="sub" style={{ margin: "-12px 0 22px" }}>Fără termen verificat încă: {missing.join(", ")}.</p> : null}

        <div className="panel">
          <div className="ph2"><h3>Toate declarațiile</h3></div>
          <div className="scroll">
            <table className="dt">
              <thead>
                <tr>
                  <th className="l">Instituție</th><th className="l">Calcul și sursă</th><th>Sumă (lei)</th><th className="l s">Termen</th>
                  {rep.platforms.map((p) => <th key={p.platformId}>{p.name}</th>)}<th className="l">Stare</th>
                </tr>
              </thead>
              <tbody>
                {shown.map((l) => {
                  const d = deadlines[l.id];
                  const left = d.ok ? daysBetween(now, d.date) : null;
                  return (
                    <tr key={l.id} className={l.ok && left != null && left >= 0 && left <= 8 ? "sel" : undefined}>
                      <td className="l"><b>{l.label}</b><span className="sub2">{l.authority}</span></td>
                      <td className="l" style={{ maxWidth: 480, whiteSpace: "normal" }}>
                        {l.ok ? <><div style={{ color: "var(--m)" }}>{l.formula}</div><Provenance from={l.from} /></> : <Gap text={l.gap} />}
                      </td>
                      <td>{l.ok ? <b>{lei2(l.amount)}</b> : "—"}</td>
                      <td className="l">{d.ok ? dateRo(d.date) : <span className="sub2" title={d.gap}>fără regulă</span>}</td>
                      {rep.platforms.map((p) => <td key={p.platformId}>{l.ok ? lei(l.byPlatform[p.platformId] ?? 0) : "—"}</td>)}
                      <td className="l">
                        {!l.ok ? <Link className="tag warn" href={`/surse#${l.ruleId}`}>de verificat</Link>
                          : left != null && left >= 0 && left <= 8 ? <span className="tag bad">în {left} {left === 1 ? "zi" : "zile"}</span>
                          : left != null && left < 0 ? <span className="tag">termen trecut</span>
                          : <span className="tag ok">calculat</span>}
                      </td>
                    </tr>
                  );
                })}
                <tr>
                  <td className="l"><b>Total</b></td><td /><td><b>{lei2(shown.reduce((a, l) => a + (l.ok ? l.amount : 0), 0))}</b></td><td />
                  {rep.platforms.map((p) => <td key={p.platformId}>{lei(shown.reduce((a, l) => a + (l.ok ? l.byPlatform[p.platformId] ?? 0 : 0), 0))}</td>)}<td />
                </tr>
              </tbody>
            </table>
          </div>
        </div>
        <div className="note">
          <span>Calculate pe {dateRo(rep.computedOn)}, din regulile verificate în vigoare la această dată. Generarea documentelor și pachetul ZIP urmează.</span>
          {admin ? <Link href={`/evenimente/${event.id}/surse`}>Editează regulile de calcul</Link> : null}
        </div>
      </div>
    </>
  );
}
