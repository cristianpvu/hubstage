import Link from "next/link";
import "../../../styles/pages/declaratii.css";
import { Header } from "@/components/Header";
import { Provenance, Gap } from "@/components/Provenance";
import { currentUser, isAdmin } from "@/server/session";
import { requireEvent, pill } from "@/server/events";
import { computeDeclarations, FX_RULE } from "@/server/calc/declaratii";
import { deadlineFor } from "@/server/calc/termene";
import { today } from "@/server/legal/rules";
import { filingsOf, obligations } from "@/server/filings/plan";
import { daysBetween, dayMonth, lei, lei2, money, moneyList, monthLong, monthShort } from "@/components/format";
import { t } from "@/i18n";
import { unit } from "@/money";

export const dynamic = "force-dynamic";

const cap = (s: string) => s[0].toUpperCase() + s.slice(1);
const iso = (y: number, m: number, d: number) => new Date(Date.UTC(y, m, d)).toISOString().slice(0, 10);
const shiftMonth = (ym: string, by: number) => new Date(Date.UTC(Number(ym.slice(0, 4)), Number(ym.slice(5, 7)) - 1 + by, 1)).toISOString().slice(0, 7);

export default async function Declaratii({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ m?: string }> }) {
  const { id } = await params;
  const { m } = await searchParams;
  const event = await requireEvent(id);
  const admin = isAdmin(await currentUser());
  const rep = computeDeclarations(id);
  const now = today();
  const eventDay = event.starts_at.slice(0, 10);

  // Depunerea fiecărei declarații (tab-ul Depuneri): obligația care ia suma din ea și starea ei pentru acest eveniment.
  const filings = filingsOf(id);
  const filingFor = (declId: string) => {
    const o = obligations().find((x) => (Array.isArray(x.declaratie) ? x.declaratie.includes(declId) : x.declaratie === declId));
    return o ? { obligation: o.id, status: filings.find((f) => f.obligation === o.id)?.status ?? null } : null;
  };
  const SENT = new Set(["aprobat", "trimis", "confirmat"]);

  const items = rep.lines.map((l) => ({
    l, d: deadlineFor(l.id, event), na: l.ok && l.formula.startsWith("nu se aplică"),
  }));
  const dated = items.flatMap((x) => (!x.na && x.d.ok ? [{ ...x, date: x.d.date }] : []));
  const order = (x: (typeof items)[number]) => (x.na ? "9" : x.d.ok ? `0${x.d.date}` : "5");
  const list = [...items].sort((a, b) => order(a).localeCompare(order(b)));

  const upcoming = dated.filter((x) => x.date >= now).sort((a, b) => a.date.localeCompare(b.date));
  const next = upcoming[0];
  const nextAll = next ? upcoming.filter((x) => x.date === next.date) : [];
  const after = upcoming.filter((x) => next && x.date !== next.date).slice(0, 3);

  // Luna afișată: cea cerută, altfel luna următorului termen, altfel luna evenimentului.
  const ym = m && /^\d{4}-\d{2}$/.test(m) ? m : (next?.date ?? eventDay).slice(0, 7);
  const y = Number(ym.slice(0, 4)), mo = Number(ym.slice(5, 7)) - 1;
  const lead = (new Date(Date.UTC(y, mo, 1)).getUTCDay() + 6) % 7;
  const len = new Date(Date.UTC(y, mo + 1, 0)).getUTCDate();
  const cells = Array.from({ length: Math.ceil((lead + len) / 7) * 7 }, (_, i) => iso(y, mo, i - lead + 1));
  const byDay = new Map<string, typeof dated>();
  for (const x of dated) byDay.set(x.date, [...(byDay.get(x.date) ?? []), x]);

  const inDays = (d: string) => daysBetween(now, d);
  const toEvent = inDays(eventDay);
  const zile = (n: number) => (Math.abs(n) === 1 ? t("zi", "day") : t("zile", "days"));

  return (
    <>
      <Header event={pill(event)} active="declaratii" />
      <div className="wrap pg-declaratii">
        <div className="hero">
          <section className="next">
            <div className="ring" aria-hidden="true" />
            {next ? (
              <>
                <span className="k">{t("Următorul termen", "Next deadline")}</span>
                <div className="days">{inDays(next.date)}<small>{zile(inDays(next.date))}</small></div>
                <h2>{nextAll.map((x) => x.l.label).join(", ")}</h2>
                <p>{dayMonth(next.date)}{nextAll.every((x) => x.l.ok) ? ` · ${money(Math.round(nextAll.reduce((a, x) => a + (x.l.ok ? x.l.amount : 0), 0)))}${t(", din toate platformele", ", across all platforms")}` : ""}</p>
              </>
            ) : (
              <>
                <span className="k">{toEvent >= 0 ? t("Până la eveniment", "Until the event") : t("De la eveniment", "Since the event")}</span>
                <div className="days">{Math.abs(toEvent)}<small>{zile(toEvent)}</small></div>
                <h2>{event.name}</h2>
                <p>{dayMonth(eventDay)}{event.venue ? ` · ${event.venue}` : ""}</p>
              </>
            )}
            {after.length ? <div className="then">{after.map((x) => <span key={x.l.id} className="tag">{x.l.label}, {dayMonth(x.date)}</span>)}</div> : null}
          </section>

          <section className="panel month">
            <div className="mh">
              <div className="nav">
                <Link href={`?m=${shiftMonth(ym, -1)}`} scroll={false} aria-label={t("Luna trecută", "Previous month")}>‹</Link>
                <b>{cap(monthLong(mo))}{y !== Number(now.slice(0, 4)) ? ` ${y}` : ""}</b>
                <Link href={`?m=${shiftMonth(ym, 1)}`} scroll={false} aria-label={t("Luna următoare", "Next month")}>›</Link>
              </div>
              <span className="due">{t("De plătit", "To pay")}{rep.gaps && rep.dueTotal ? t(", ce se poate calcula", ", as far as known") : ""} <b>{rep.dueTotal ? money(Math.round(rep.dueTotal)) : "—"}</b></span>
            </div>
            <div className="cal">
              {t("L Ma Mi J V S D", "Mo Tu We Th Fr Sa Su").split(" ").map((d) => <span key={d} className="dn">{d}</span>)}
              {cells.map((d) => {
                const dl = byDay.get(d) ?? [];
                const cls = ["c", d.slice(0, 7) === ym ? "cur" : "", d === now ? "today" : "", d === eventDay ? "ev" : ""].filter(Boolean).join(" ");
                return (
                  <div key={d} className={cls} title={dl.length ? dl.map((x) => x.l.label).join(", ") : undefined}>
                    {Number(d.slice(8, 10))}
                    {d === eventDay ? <em>{t("evenimentul", "event")}</em> : null}
                    {dl.length ? <div className="dl">{dl.map((x) => <i key={x.l.id} />)}</div> : null}
                  </div>
                );
              })}
            </div>
          </section>
        </div>

        <div className="sec">
          <h3>{t("Toate declarațiile, în ordinea termenelor", "All tax returns, by deadline")} <Link href={`/evenimente/${id}/simulator`} className="btn sm" style={{ marginLeft: 10, verticalAlign: 2 }}>{t("Dacă se schimbă legea", "If the law changes")}</Link></h3>
          <span className="sub">
            {t(`${rep.lines.length} declarații`, `${rep.lines.length} returns`)} · {lei(rep.totals.tickets)} {t("bilete", "tickets")} · {rep.fxGap || Object.keys(rep.totals.by).length > 1 ? moneyList(rep.totals.by) : money(rep.totals.gross)} {t("încasați", "taken")}
            {rep.fx?.rates.length && !rep.fxGap ? t(` (în lei: ${money(rep.totals.gross)}, la cursul BNR din ziua fiecărei vânzări)`, ` (${money(rep.totals.gross)} at the BNR rate on each sale day)`) : ""}
            {rep.profile.firma ? t(` · pentru ${rep.profile.firma}`, ` · for ${rep.profile.firma}`) : ""}
            {rep.profile.platitorTva === null ? "" : rep.profile.platitorTva ? t(", plătitoare de TVA", ", VAT-registered") : t(", neplătitoare de TVA", ", not VAT-registered")}
            {admin ? <> · <Link href={`/evenimente/${event.id}/surse`}>{t("Editează regulile", "Edit the rules")}</Link></> : null}
          </span>
        </div>
        <div className="list">
          {list.map(({ l, d, na }) => {
            const left = d.ok ? inDays(d.date) : null;
            return (
              <details key={l.id} className={`it${na ? " na" : ""}`}>
                <summary>
                  <div className="date">
                    {d.ok && !na ? <><b>{Number(d.date.slice(8, 10))}</b><span>{monthShort(Number(d.date.slice(5, 7)) - 1)}</span></> : <b className="none">—</b>}
                  </div>
                  <div className="what">
                    <h4>{l.label}</h4>
                    <p>{na && l.ok ? l.formula : l.authority}</p>
                  </div>
                  {(() => {
                    const fl = na ? null : filingFor(l.id);
                    if (!fl) return <span />;
                    const sent = fl.status != null && SENT.has(fl.status);
                    const ready = fl.status === "pregatit";
                    return (
                      // <a> simplu: o navigare completă, ca depunerea să fie :target și să apară evidențiată
                      <a className={`go${ready ? " ready" : sent ? " sent" : ""}`} href={`/evenimente/${id}/depuneri#o-${fl.obligation}`}>
                        {sent ? (fl.status === "aprobat" ? t("Aprobat", "Approved") : t("Depus", "Filed")) : ready ? t("Trimite", "Send") : t("Depune", "File")}
                      </a>
                    );
                  })()}
                  <div className="amt">
                    {na ? <span className="tag">{t("nu se aplică", "not applicable")}</span>
                      : !l.ok ? <span className="tag">{l.ruleId === FX_RULE ? t("curs valutar", "exchange rate") : t("în verificare", "being verified")}</span>
                      : <><b>{lei(Math.round(l.amount))}</b><span>{left != null && left >= 0 && left <= 8 ? <em>{t(`în ${left} ${zile(left)}`, `in ${left} ${zile(left)}`)}</em> : unit("RON")}</span></>}
                  </div>
                </summary>
                <div className="more">
                  {l.ok ? (
                    <>
                      {!na ? <p className="f">{l.formula} = <b>{money(l.amount, "RON", true)}</b></p> : null}
                      {!na && rep.platforms.length ? (
                        <div className="pls">
                          {rep.platforms.map((p) => <span key={p.platformId}><i style={{ background: p.color ?? event.accent }} />{p.name} <b>{lei(l.byPlatform[p.platformId] ?? 0)}</b></span>)}
                        </div>
                      ) : null}
                      <Provenance from={l.from} />
                    </>
                  ) : <Gap text={l.gap} />}
                  {!d.ok && !na ? <Gap text={`${t("termen", "deadline")}: ${d.gap}`} /> : null}
                </div>
              </details>
            );
          })}
        </div>
      </div>
    </>
  );
}
