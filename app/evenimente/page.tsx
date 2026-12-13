import Link from "next/link";
import "../styles/pages/evenimente.css";
import { Header } from "@/components/Header";
import { Poster } from "@/components/Poster";
import { listEvents, type EventRow } from "@/server/events";
import { computeDeclarations } from "@/server/calc/declaratii";
import { decont } from "@/server/calc/decont";
import { deadlineFor } from "@/server/calc/termene";
import { dailyTotals, eventCurrency, eventTotals, metaOf } from "@/server/calc/sales";
import { cash } from "@/server/calc/bani";
import { periodOf, previous, stats } from "@/server/calc/perioade";
import { PeriodCompare } from "@/components/PeriodCompare";
import { getDb } from "@/server/db";
import { requireUser } from "@/server/session";
import { today } from "@/server/legal/rules";
import { dateRo, daysBetween, dayMonth, lei, moneyList } from "@/components/format";
import { convert } from "@/server/fx";
import { currenciesOf, unit } from "@/money";
import { LiveSearch } from "./LiveSearch";
import { plural, t } from "@/i18n";
import { brief } from "@/server/calc/brief";

export const dynamic = "force-dynamic";

const STATUS = (): Record<string, [string, string]> => ({
  vanzare: ["ok", t("în vânzare", "on sale")], presale: ["warn", "presale"], ciorna: ["", t("ciornă", "draft")],
  inchis: ["ok", t("închis", "closed")], decont_deschis: ["warn", t("decont deschis", "settlement open")],
});

function summary(e: EventRow) {
  const rep = computeDeclarations(e.id);
  const dec = decont(e);
  const reviews = (getDb().prepare("SELECT COUNT(*) n FROM sales_reports WHERE event_id = ? AND status = 'de_verificat'").get(e.id) as { n: number }).n;
  // Vânzările: în moneda evenimentului pentru cardul lui, în lei pentru totalurile portofoliului (la cursul BNR din ziua vânzării).
  const own = eventTotals(e);
  const ron = eventCurrency(e) === "RON" ? own : eventTotals(e, "RON");
  const toRecoverRon = currenciesOf(dec.toRecoverBy).reduce((a, c) => { const k = convert(dec.toRecoverBy[c], c, "RON", today()); return a + (k.ok ? k.amount : 0); }, 0);
  return { e, rep, dec, reviews, alerts: dec.diffs + reviews, meta: metaOf(e), own, ron, toRecoverRon };
}

export default async function Evenimente({ searchParams }: { searchParams: Promise<{ f?: string; q?: string; per?: string; de?: string; pana?: string }> }) {
  const sp = await searchParams;
  const now = today();
  const me = await requireUser();
  const events = listEvents(me.id);
  const upcoming = events.filter((e) => e.starts_at.slice(0, 10) >= now);
  const past = events.filter((e) => e.starts_at.slice(0, 10) < now).reverse();
  const drafts = upcoming.filter((e) => metaOf(e).status === "ciorna");
  const f = sp.f === "trecute" || sp.f === "toate" || sp.f === "ciorne" ? sp.f : "viitoare";
  const pool = f === "trecute" ? past : f === "toate" ? [...upcoming, ...past] : f === "ciorne" ? drafts : upcoming;
  // Fiecare eveniment se calculează o singură dată, oricâte liste îl folosesc.
  const memo = new Map<string, ReturnType<typeof summary>>();
  const sum = (e: EventRow) => { let s = memo.get(e.id); if (!s) { s = summary(e); memo.set(e.id, s); } return s; };
  const shown = pool.map(sum);

  const up = upcoming.map(sum);
  const gross = up.reduce((a, s) => a + s.ron.gross, 0);
  const tickets = up.reduce((a, s) => a + s.own.tickets, 0);
  const capacity = up.reduce((a, s) => a + (s.e.capacity ?? 0), 0);
  const pastS = past.map(sum);
  const recover = up.reduce((a, s) => a + s.toRecoverRon, 0) + pastS.reduce((a, s) => a + s.toRecoverRon, 0);
  const diffEvents = [...up, ...pastS].filter((s) => s.toRecoverRon > 0);
  // Încasările zilnice din ultimele 30 de zile, toate evenimentele viitoare la un loc (merge la fel cu 3 sau 300 de evenimente).
  const trend = dailyTotals(upcoming.map((e) => e.id), now, 30);
  const TW = 600, TH = 64;
  const tmax = Math.max(1, ...trend.map((t) => t.gross));
  const line = trend.map((t, i) => `${i ? "L" : "M"}${((i / (trend.length - 1)) * TW).toFixed(1)},${(TH - 4 - (t.gross / tmax) * (TH - 8)).toFixed(1)}`).join(" ");
  const week = trend.slice(-7).reduce((a, t) => a + t.gross, 0);
  const prevWeek = trend.slice(-14, -7).reduce((a, t) => a + t.gross, 0);

  // Termene în următoarele 14 zile: doar cele care vin din reguli verificate.
  const dl = up.flatMap((s) => s.rep.lines.map((l) => ({ l, d: deadlineFor(l.id, s.e) })));
  const soon = dl.filter((x) => x.d.ok && daysBetween(now, x.d.date) >= 0 && daysBetween(now, x.d.date) <= 14).sort((a, b) => (a.d.ok && b.d.ok ? a.d.date.localeCompare(b.d.date) : 0));
  const unknown = dl.filter((x) => !x.d.ok).length;

  // Bani acum, pe toate evenimentele cu bani încă în mișcare (viitoare + cele terminate în ultimele 60 de zile).
  const live = [...upcoming, ...past.filter((e) => daysBetween(e.starts_at, now) <= 60)].map((e) => ({ e, c: cash(e, now) }));
  const money = live.reduce((a, { c }) => ({ bank: a.bank + c.inBank, plat: a.plat + c.atPlatform, rate: a.rate + c.outstanding, aside: a.aside + c.setAside, free: a.free + c.free }), { bank: 0, plat: 0, rate: 0, aside: 0, free: 0 });
  const nextIn = live.flatMap(({ e, c }) => c.channels.filter((ch) => ch.atPlatform > 0 && ch.nextPayout).map((ch) => ({ e, ch }))).sort((a, b) => a.ch.nextPayout!.localeCompare(b.ch.nextPayout!))[0];
  const overdue = live.reduce((a, { c }) => a + c.rates.overdue, 0);

  // De făcut azi: tot ce cere atenție pe portofoliu, din datele deja calculate mai sus.
  const cashOf = new Map(live.map(({ e, c }) => [e.id, c]));
  const todo = brief([...up, ...pastS.filter((s) => cashOf.has(s.e.id) || s.toRecoverRon > 0)].map((s) => ({
    e: s.e, dec: s.dec, reviews: s.reviews, cash: cashOf.get(s.e.id),
    deadlines: dl.filter((x) => x.d.ok && x.l && s.rep.lines.includes(x.l)).map((x) => ({ label: x.l.label, date: (x.d as { date: string }).date })),
  })), now);
  const urgent = todo.filter((x) => x.level === "bad").length;

  // Comparație pe perioade, pe toate evenimentele (viitoare și trecute).
  const perKind = ["7", "30", "luna", "90", "custom"].includes(sp.per ?? "") ? sp.per! : "30";
  const curP = periodOf(perKind, now, sp.de, sp.pana);
  const allIds = events.map((e) => e.id);
  const pcCur = stats(allIds, curP), pcPrev = stats(allIds, previous(curP));
  const names = Object.fromEntries(events.map((e) => [e.id, e.name]));

  const link = (o: Record<string, string | undefined>) => {
    const u = new URLSearchParams();
    const m = { f: f === "viitoare" ? undefined : f, per: sp.per, de: sp.de, pana: sp.pana, ...o };
    for (const [k, v] of Object.entries(m)) if (v) u.set(k, v);
    return `/evenimente${u.size ? `?${u}` : ""}`;
  };

  // Cont nou, fără niciun eveniment: doar primul pas, fără cifre goale.
  if (!events.length) {
    return (
      <>
        <Header active="evenimente" />
        <div className="wrap pg-evenimente">
          <div className="ph"><div><h1>{t("Evenimente", "Events")}</h1><p>{t("Încă nu ai niciun eveniment.", "You don't have any events yet.")}</p></div></div>
          <div className="panel welcome">
            <h2>{t("Adaugă primul tău eveniment", "Add your first event")}</h2>
            <p>{t("Pornește de la afiș, de la emailul sălii sau de la un brief: completăm formularul din el. Apoi aduci rapoartele de pe platforme și HubStage calculează vânzările, banii, taxele și decontul.", "Start from the poster, the venue's email or a brief: we fill in the form from it. Then bring in the platform reports and HubStage works out sales, cash, taxes and settlement.")}</p>
            <div className="acts" style={{ justifyContent: "flex-start" }}>
              <Link className="btn" href="/evenimente/nou">{t("Adaugă eveniment", "Add event")}</Link>
              <Link className="btn ghost" href="/evenimente/nou/inbox">{t("Din emailul primit", "From an email")}</Link>
            </div>
          </div>
        </div>
      </>
    );
  }

  return (
    <>
      <Header active="evenimente" />
      <div className="wrap pg-evenimente">
        <div className="ph">
          <div>
            <h1>{t("Evenimente", "Events")}</h1>
            <p>
              {t(`${upcoming.length} în vânzare sau presale`, `${upcoming.length} on sale or in presale`)}
              {drafts.length ? `, ${drafts.length} ${plural(drafts.length, ["ciornă", "ciorne"], ["draft", "drafts"])}` : ""}
              {t(". Alege un eveniment ca să-i deschizi tabloul.", ". Pick an event to open its dashboard.")}
            </p>
          </div>
        </div>
        <section className="sum" aria-label={t("Rezumat", "Summary")}>
          <div className="c money">
            <span className="lb">
              {t("Încasat din evenimentele viitoare", "Gross sales, upcoming events")}
              {up.some((s) => s.ron.converted) ? t(", cu vânzările în valută la cursul BNR", ", foreign-currency sales at the BNR rate") : ""}
            </span>
            <b className="big">{lei(gross)}<small>{unit("RON")}</small></b>
            <div className="trend">
              <svg viewBox={`0 0 ${TW} ${TH}`} preserveAspectRatio="none" role="img" aria-label={t(`Încasări zilnice, ultimele ${trend.length} zile`, `Daily sales, last ${trend.length} days`)}>
                <defs><linearGradient id="tg" x1="0" x2="0" y1="0" y2="1"><stop offset="0" style={{ stopColor: "var(--accent)" }} stopOpacity=".45" /><stop offset="1" style={{ stopColor: "var(--accent)" }} stopOpacity="0" /></linearGradient></defs>
                <path d={`${line} L${TW},${TH} L0,${TH} Z`} fill="url(#tg)" />
                <path d={line} fill="none" style={{ stroke: "var(--accent)" }} strokeWidth="2" vectorEffect="non-scaling-stroke" strokeLinejoin="round" />
              </svg>
              <div className="tl">
                <span>{t(`Ultimele ${trend.length} de zile`, `Last ${trend.length} days`)}</span>
                <span>
                  <b>{lei(week)} {unit("RON")}</b> {t("în ultimele 7 zile", "in the last 7 days")}
                  {prevWeek ? <em className={week >= prevWeek ? "up" : "dn"}>{week >= prevWeek ? "+" : "−"}{Math.abs(Math.round(((week - prevWeek) / prevWeek) * 100))}% {t("față de săptămâna precedentă", "vs the previous week")}</em> : null}
                </span>
              </div>
            </div>
          </div>
          <div className="c">
            <span className="lb">{t("Bilete vândute", "Tickets sold")}</span>
            <b className="big">{lei(tickets)}<small>/{lei(capacity)}</small></b>
            <div className="meter"><i style={{ width: `${capacity ? Math.min(100, (tickets / capacity) * 100) : 0}%` }} /></div>
            <p className="nt">{capacity ? t(`${Math.round((tickets / capacity) * 100)}% din locurile puse în vânzare`, `${Math.round((tickets / capacity) * 100)}% of seats on sale`) : t("fără capacitate", "no capacity set")}</p>
          </div>
          <div className="c">
            <span className="lb">{t("Termene în următoarele 14 zile", "Deadlines in the next 14 days")}</span>
            <b className="big">{unknown && !soon.length ? "—" : soon.length}</b>
            <p className="nt">
              {unknown && !soon.length
                ? t(`${unknown} termene în pregătire`, `${unknown} deadlines being prepared`)
                : soon[0]?.d.ok ? t(`Cel mai apropiat: ${soon[0].l.label}, ${dayMonth(soon[0].d.date)}`, `Next: ${soon[0].l.label}, ${dayMonth(soon[0].d.date)}`)
                : t("Niciun termen apropiat", "Nothing due soon")}
            </p>
          </div>
          <div className={`c${recover > 0 ? " bad" : ""}`}>
            <span className="lb">{t("De recuperat de la platforme", "To recover from platforms")}</span>
            <b className="big">{lei(recover)}<small>{unit("RON")}</small></b>
            {diffEvents.length ? (
              <div className="rec">
                {[...diffEvents].sort((a, b) => b.toRecoverRon - a.toRecoverRon).slice(0, 3).map((s) => (
                  <Link key={s.e.id} href={`/evenimente/${s.e.id}/decont`}><span>{s.e.name}</span><em>{moneyList(s.dec.toRecoverBy)}</em></Link>
                ))}
                {diffEvents.length > 3 ? <span className="more">{t("și încă", "and")} {diffEvents.length - 3} {t(diffEvents.length - 3 === 1 ? "eveniment" : "evenimente", diffEvents.length - 3 === 1 ? "more event" : "more events")}</span> : null}
              </div>
            ) : <p className="nt">{t("Deconturile sunt corecte.", "All settlements match the contracts.")}</p>}
          </div>
        </section>

        <section className="money-strip" aria-label={t("Bani acum", "Cash now")}>
          <div className="ms-h"><b>{t("Bani acum", "Cash now")}</b><span>{t("din toate evenimentele, în lei", "across all events, in RON")}</span></div>
          <div><span>{t("În cont", "In the bank")}</span><b>{lei(Math.round(money.bank))}</b></div>
          <div><span>{t("La platforme", "Held by platforms")}</span><b>{lei(Math.round(money.plat))}</b>{nextIn ? nextIn.ch.nextPayout! < now ? <em className="dn">{t(`${nextIn.ch.name} întârzie din ${dayMonth(nextIn.ch.nextPayout!)}`, `${nextIn.ch.name} late since ${dayMonth(nextIn.ch.nextPayout!)}`)} ({nextIn.e.name})</em> : <em>{t("următorul", "next")}: {nextIn.ch.name}, {dayMonth(nextIn.ch.nextPayout!)}</em> : null}</div>
          <div><span>{t("Din rate", "From instalments")}</span><b>{lei(Math.round(money.rate))}</b>{overdue ? <em className="dn">{overdue} {t("întârziate", "overdue")}</em> : null}</div>
          <div><span>{t("De pus deoparte", "To set aside")}</span><b>{lei(Math.round(money.aside))}</b><em>{t("taxe, drepturi, retururi", "taxes, royalties, refunds")}</em></div>
          <div className="fr"><span>{t("Poți cheltui", "You can spend")}</span><b style={{ color: money.free >= 0 ? "var(--ok)" : "var(--bad)" }}>{lei(Math.round(money.free))}</b>
            <em title={live.filter(({ c }) => c.free < 0).map(({ e }) => e.name).join(", ")}>{(() => { const n = live.filter(({ c }) => c.free < 0).length; return n ? t(`${n} ${n === 1 ? "eveniment" : "evenimente"} pe minus până vin viramentele`, `${n} ${n === 1 ? "event" : "events"} below zero until payouts arrive`) : t("după taxe și costuri", "after taxes and costs"); })()}</em></div>
        </section>

        {todo.length ? (
          <section className="panel todo" aria-label={t("De făcut azi", "Today's to-dos")}>
            <div className="ph2"><h3>{t("De făcut azi", "Today's to-dos")}</h3><div className="r"><span className="sub">{urgent ? t(`${urgent} urgente · `, `${urgent} urgent · `) : ""}{t(`${todo.length} în total, din toate evenimentele`, `${todo.length} in total, across all events`)}</span></div></div>
            <ul>
              {todo.slice(0, 6).map((x, i) => (
                <li key={i} className={x.level}>
                  <i /><span className="ev">{x.event}</span><span className="tx">{x.text}</span><Link className="btn sm ghost" href={x.href}>{x.cta}</Link>
                </li>
              ))}
            </ul>
            {todo.length > 6 ? (
              <details><summary>{t(`încă ${todo.length - 6}`, `${todo.length - 6} more`)}</summary><ul>
                {todo.slice(6).map((x, i) => (
                  <li key={i} className={x.level}><i /><span className="ev">{x.event}</span><span className="tx">{x.text}</span><Link className="btn sm ghost" href={x.href}>{x.cta}</Link></li>
                ))}
              </ul></details>
            ) : null}
          </section>
        ) : null}

        <div className="toolbar">
          <div className="seg">
            <Link href={link({ f: undefined })} className={f === "viitoare" ? "on" : undefined}>{t("Viitoare", "Upcoming")} {upcoming.length}</Link>
            {drafts.length ? <Link href={link({ f: "ciorne" })} className={f === "ciorne" ? "on" : undefined}>{t("Ciorne", "Drafts")} {drafts.length}</Link> : null}
            <Link href={link({ f: "trecute" })} className={f === "trecute" ? "on" : undefined}>{t("Trecute", "Past")} {past.length}</Link>
            <Link href={link({ f: "toate" })} className={f === "toate" ? "on" : undefined}>{t("Toate", "All")}</Link>
          </div>
          <span className="sp" />
          <LiveSearch initial={sp.q ?? ""} />
          <Link className="btn" href="/evenimente/nou">{t("Adaugă eveniment", "Add event")}</Link>
        </div>

        <div className="grid" id="grid">
          {shown.map((s) => {
            const sold = s.e.capacity ? Math.round((s.own.tickets / s.e.capacity) * 100) : 0;
            const st = STATUS()[s.meta.status ?? "vanzare"] ?? STATUS().vanzare;
            return (
              <Link key={s.e.id} className="ec" href={`/evenimente/${s.e.id}/tablou`} style={{ ["--accent" as string]: s.e.accent }} data-q={[s.e.name, s.e.venue, s.e.city].filter(Boolean).join(" ")}>
                <div className="th"><Poster event={s.e} /><div className="st"><span className={`tag ${st[0]}`}>{st[1]}</span></div></div>
                <div className="bd">
                  <h3><i />{s.e.name}</h3>
                  <div className="mt">{[s.e.venue, s.e.city].filter(Boolean).join(", ")} · {dateRo(s.e.starts_at)}</div>
                  <div className="bar" aria-label={t(`${sold}% vândut`, `${sold}% sold`)}><i style={{ width: `${Math.min(100, sold)}%` }} /></div>
                  <div className="nums">
                    <div><span>{t("Vândut", "Sold")}</span><b>{s.e.capacity ? `${sold}%` : "—"}</b></div>
                    <div><span>{t("Bilete", "Tickets")}</span><b>{lei(s.own.tickets)}</b></div>
                    <div><span>{t("Brut", "Gross")}, {unit(s.own.currency)}</span><b>{lei(s.own.gross)}</b></div>
                  </div>
                </div>
                <div className="ft">
                  <span className="pl">
                    {s.rep.platforms.map((p) => <i key={p.platformId} style={{ background: p.color ?? "var(--accent)" }} />)}
                    <span style={{ marginLeft: 6 }}>{s.rep.platforms.length ? `${s.rep.platforms.length} ${plural(s.rep.platforms.length, ["platformă", "platforme"], ["platform", "platforms"])}` : t("niciun raport încă", "no reports yet")}</span>
                  </span>
                  {s.alerts ? <span className="tag bad">{s.alerts} {plural(s.alerts, ["problemă", "probleme"], ["issue", "issues"])}</span> : <span className="tag">{t("la zi", "up to date")}</span>}
                </div>
              </Link>
            );
          })}
          {f !== "trecute" ? (
            <Link className="new" href="/evenimente/nou"><span className="plus">+</span><b>{t("Adaugă eveniment", "Add event")}</b><span>{t("Încarcă afișul. Ne ocupăm noi de rest.", "Upload the poster. We'll handle the rest.")}</span></Link>
          ) : null}
        </div>
        <p className="sub" id="grid-empty" hidden={shown.length > 0} style={{ marginTop: 8 }}>{t("Niciun eveniment nu se potrivește filtrelor.", "No events match these filters.")}</p>
        <div style={{ marginTop: 22 }}>
          <PeriodCompare cur={pcCur} prev={pcPrev} kind={perKind} names={names} href={(o) => `${link(o)}#perioade`} hidden={f === "viitoare" ? {} : { f }} />
        </div>
      </div>
    </>
  );
}

