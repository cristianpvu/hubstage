import Link from "next/link";
import "../styles/pages/evenimente.css";
import { Header } from "@/components/Header";
import { Poster } from "@/components/Poster";
import { listEvents, type EventRow } from "@/server/events";
import { computeDeclarations } from "@/server/calc/declaratii";
import { decont } from "@/server/calc/decont";
import { deadlineFor } from "@/server/calc/termene";
import { metaOf } from "@/server/calc/sales";
import { getDb } from "@/server/db";
import { today } from "@/server/legal/rules";
import { dateRo, daysBetween, dayMonth, lei } from "@/components/format";
import { LiveSearch } from "./LiveSearch";

export const dynamic = "force-dynamic";

const STATUS: Record<string, [string, string]> = {
  vanzare: ["ok", "în vânzare"], presale: ["warn", "presale"], ciorna: ["", "ciornă"],
  inchis: ["ok", "închis"], decont_deschis: ["warn", "decont deschis"],
};

function summary(e: EventRow) {
  const rep = computeDeclarations(e.id);
  const dec = decont(e);
  const reviews = (getDb().prepare("SELECT COUNT(*) n FROM sales_reports WHERE event_id = ? AND status = 'de_verificat'").get(e.id) as { n: number }).n;
  return { e, rep, dec, reviews, alerts: dec.diffs + reviews, meta: metaOf(e) };
}

export default async function Evenimente({ searchParams }: { searchParams: Promise<{ f?: string; q?: string }> }) {
  const sp = await searchParams;
  const now = today();
  const events = listEvents();
  const upcoming = events.filter((e) => e.starts_at.slice(0, 10) >= now);
  const past = events.filter((e) => e.starts_at.slice(0, 10) < now).reverse();
  const drafts = upcoming.filter((e) => metaOf(e).status === "ciorna");
  const f = sp.f === "trecute" || sp.f === "toate" || sp.f === "ciorne" ? sp.f : "viitoare";
  const pool = f === "trecute" ? past : f === "toate" ? [...upcoming, ...past] : f === "ciorne" ? drafts : upcoming;
  const shown = pool.map(summary);

  const up = upcoming.map(summary);
  const gross = up.reduce((a, s) => a + s.rep.totals.gross, 0);
  const tickets = up.reduce((a, s) => a + s.rep.totals.tickets, 0);
  const capacity = up.reduce((a, s) => a + (s.e.capacity ?? 0), 0);
  const recover = up.reduce((a, s) => a + s.dec.toRecover, 0) + past.map(summary).reduce((a, s) => a + s.dec.toRecover, 0);
  const diffEvents = [...up, ...past.map(summary)].filter((s) => s.dec.toRecover > 0);
  const diffCount = diffEvents.reduce((a, s) => a + s.dec.diffs, 0);

  // Termene în următoarele 14 zile: doar cele care vin din reguli verificate.
  const dl = up.flatMap((s) => s.rep.lines.map((l) => ({ l, d: deadlineFor(l.id, s.e) })));
  const soon = dl.filter((x) => x.d.ok && daysBetween(now, x.d.date) >= 0 && daysBetween(now, x.d.date) <= 14).sort((a, b) => (a.d.ok && b.d.ok ? a.d.date.localeCompare(b.d.date) : 0));
  const unknown = dl.filter((x) => !x.d.ok).length;

  const link = (o: Record<string, string | undefined>) => {
    const u = new URLSearchParams();
    const m = { f: f === "viitoare" ? undefined : f, ...o };
    for (const [k, v] of Object.entries(m)) if (v) u.set(k, v);
    return `/evenimente${u.size ? `?${u}` : ""}`;
  };

  return (
    <>
      <Header active="evenimente" summary={{ title: "Toate evenimentele", meta: `${upcoming.length} active` }} />
      <div className="wrap pg-evenimente">
        <div className="ph">
          <div>
            <h1>Evenimente</h1>
            <p>{upcoming.length} în vânzare sau presale{drafts.length ? `, ${drafts.length} ${drafts.length === 1 ? "ciornă" : "ciorne"}` : ""}. Alege un eveniment ca să-i deschizi tabloul.</p>
          </div>
        </div>
        <div className="toolbar">
          <div className="seg">
            <Link href={link({ f: undefined })} className={f === "viitoare" ? "on" : undefined}>Viitoare {upcoming.length}</Link>
            {drafts.length ? <Link href={link({ f: "ciorne" })} className={f === "ciorne" ? "on" : undefined}>Ciorne {drafts.length}</Link> : null}
            <Link href={link({ f: "trecute" })} className={f === "trecute" ? "on" : undefined}>Trecute {past.length}</Link>
            <Link href={link({ f: "toate" })} className={f === "toate" ? "on" : undefined}>Toate</Link>
          </div>
          <span className="sp" />
          <LiveSearch initial={sp.q ?? ""} />
          <Link className="btn" href="/evenimente/nou">Adaugă eveniment</Link>
        </div>

        <div className="kpis">
          <div className="kpi"><span>Încasat, evenimentele active</span><b>{lei(gross)}<small>lei</small></b><em>din rapoartele confirmate</em></div>
          <div className="kpi"><span>Bilete vândute</span><b>{lei(tickets)}</b><em>din {lei(capacity)} puse în vânzare</em></div>
          {unknown && !soon.length ? (
            <Link className="kpi" href="/surse"><span>Termene în următoarele 14 zile</span><b>—</b><em>{unknown} termene așteaptă reguli verificate</em></Link>
          ) : (
            <div className="kpi"><span>Termene în următoarele 14 zile</span><b>{soon.length}</b><em>{soon[0]?.d.ok ? `cel mai apropiat: ${soon[0].l.label}, ${dayMonth(soon[0].d.date)}` : "niciun termen apropiat"}</em></div>
          )}
          <div className={`kpi${recover > 0 ? " hot" : ""}`}><span>De recuperat de la platforme</span><b>{lei(recover)}<small>lei</small></b><em className={recover > 0 ? "dn" : undefined}>{recover > 0 ? `${diffCount} ${diffCount === 1 ? "diferență" : "diferențe"} la ${diffEvents.length} ${diffEvents.length === 1 ? "eveniment" : "evenimente"}` : "deconturi corecte"}</em></div>
        </div>

        <div className="grid" id="grid">
          {shown.map((s) => {
            const sold = s.e.capacity ? Math.round((s.rep.totals.tickets / s.e.capacity) * 100) : 0;
            const st = STATUS[s.meta.status ?? "vanzare"] ?? STATUS.vanzare;
            return (
              <Link key={s.e.id} className="ec" href={`/evenimente/${s.e.id}/tablou`} style={{ ["--accent" as string]: s.e.accent }} data-q={[s.e.name, s.e.venue, s.e.city].filter(Boolean).join(" ")}>
                <div className="th"><Poster event={s.e} /><div className="st"><span className={`tag ${st[0]}`}>{st[1]}</span></div></div>
                <div className="bd">
                  <h3><i />{s.e.name}</h3>
                  <div className="mt">{[s.e.venue, s.e.city].filter(Boolean).join(", ")} · {dateRo(s.e.starts_at)}</div>
                  <div className="bar" aria-label={`${sold}% vândut`}><i style={{ width: `${Math.min(100, sold)}%` }} /></div>
                  <div className="nums">
                    <div><span>Vândut</span><b>{s.e.capacity ? `${sold}%` : "—"}</b></div>
                    <div><span>Bilete</span><b>{lei(s.rep.totals.tickets)}</b></div>
                    <div><span>Brut, lei</span><b>{lei(s.rep.totals.gross)}</b></div>
                  </div>
                </div>
                <div className="ft">
                  <span className="pl">
                    {s.rep.platforms.map((p) => <i key={p.platformId} style={{ background: p.color ?? "var(--accent)" }} />)}
                    <span style={{ marginLeft: 6 }}>{s.rep.platforms.length ? `${s.rep.platforms.length} ${s.rep.platforms.length === 1 ? "platformă" : "platforme"}` : "niciun raport încă"}</span>
                  </span>
                  {s.alerts ? <span className="tag bad">{s.alerts} {s.alerts > 1 ? "probleme" : "problemă"}</span> : <span className="tag">la zi</span>}
                </div>
              </Link>
            );
          })}
          {f !== "trecute" ? (
            <Link className="new" href="/evenimente/nou"><span className="plus">+</span><b>Adaugă eveniment</b><span>Încarcă afișul. Ne ocupăm noi de rest.</span></Link>
          ) : null}
        </div>
        <p className="sub" id="grid-empty" hidden={shown.length > 0} style={{ marginTop: 8 }}>Niciun eveniment nu se potrivește filtrelor.</p>
      </div>
    </>
  );
}

