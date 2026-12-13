import Link from "next/link";
import type { EventRow } from "@/server/events";
import { allocation, channelViews, checksFor, listing, statusLabel, variants } from "@/server/publicare";
import { daysBetween, dayMonth, lei, money, num1 } from "@/components/format";
import { plural, t } from "@/i18n";
import { CopyButton } from "@/components/CopyButton";
import { channelStatusAction, descriptionAction, moveQuotaAction, quotaAction } from "./actions";

// Lansarea evenimentului pe toate canalele: verificări, pachetul de listare, stadiul fiecărui canal și cotele.
const TONE: Record<string, string> = { ceruta: "warn", configurata: "", live: "ok", respinsa: "bad" };

export function Lansare({ event, userId, now }: { event: EventRow; userId: number; now: string }) {
  const id = event.id;
  const l = listing(event);
  const vs = variants(l);
  const checks = checksFor(event, userId, now);
  const views = channelViews(event, userId, now);
  const daysLeft = Math.max(0, daysBetween(now, event.starts_at));
  const alloc = allocation(views.map((v) => ({ id: v.channel.id, name: v.channel.name, cota: v.pub.cota ?? null, sold: v.sold, rate14: v.rate14 })), daysLeft);
  const name = (pid: string) => views.find((v) => v.channel.id === pid)?.channel.name ?? pid;
  const live = views.filter((v) => v.pub.status === "live").length;
  const blocking = checks.filter((c) => !c.ok && c.level === "blocheaza");
  const warn = checks.filter((c) => !c.ok && c.level === "atentie");
  const pack = [`${l.titlu}`, `${l.data} ${l.ora} · ${[l.loc, l.oras].filter(Boolean).join(", ")}`, l.descriere, ...l.categorii.map((c) => `${c.nume}: ${money(c.pret, c.moneda)}${c.locuri ? ` (${lei(c.locuri)} ${t("locuri", "seats")})` : ""}`)].join("\n");

  return (
    <section id="lansare" className="lans">
      <div className="panel lans-card">
        <div>
          <span className="sub">{live === views.length && views.length ? t("Live peste tot", "Live everywhere") : t("Canale live", "Live channels")}</span>
          <b className="big-l">{live}<small> {t("din", "of")} {views.length}</small></b>
        </div>
        <div className="lans-ch">
          {views.map((v) => (
            <div key={v.channel.id} className={`lc ${TONE[v.pub.status] ?? ""}`}>
              <span><i />{v.channel.name}</span>
              <b>{v.pub.status === "live" ? `${lei(v.sold)} ${t("bilete", "tickets")}` : statusLabel(v.pub.status)}</b>
            </div>
          ))}
        </div>
        <div className="lans-steps">
          {blocking.length ? <span className="tag bad">{t(`${blocking.length} de rezolvat înainte de publicare`, `${blocking.length} to fix before publishing`)}</span> : live < views.length ? <span className="tag ok">{t("gata de publicare", "ready to publish")}</span> : null}
          {warn.length ? <span className="tag warn">{warn.length} {plural(warn.length, ["recomandare", "recomandări"], ["suggestion", "suggestions"])}</span> : null}
        </div>
      </div>

      <div className="lans-g">
        <div className="panel">
          <div className="ph2"><h3>{t("Înainte de publicare", "Before publishing")}</h3></div>
          <ul className="checks">
            {checks.map((c) => <li key={c.id} className={c.ok ? "ok" : c.level === "blocheaza" ? "bad" : "warn"}><i />{c.text}</li>)}
          </ul>
          <p className="note" style={{ marginTop: 10 }}>{t("Comisionul se trece la ", "Commission is set under ")}<Link href={`/evenimente/${id}/canale`}>{t("Canale", "Channels")}</Link>{t(", iar termenul de plată la ", " and payout terms under ")}<Link href={`/evenimente/${id}/bani#termeni`}>{t("Bani", "Cash")}</Link>.</p>
        </div>

        <div className="panel">
          <div className="ph2">
            <h3>{t("Pachetul de listare", "Listing pack")}</h3>
            <div className="r">
              <CopyButton text={pack} label={t("Copiază tot", "Copy all")} />
              <a className="btn sm" href={`/evenimente/${id}/anunta/listare`}>JSON</a>
              <a className="btn sm" href={`/evenimente/${id}/anunta/listare?f=csv`}>CSV</a>
            </div>
          </div>
          <p className="sub">{t("Un singur text, scris o dată, folosit pe toate canalele. Variantele de mai jos respectă lungimile obișnuite ale câmpurilor.", "One text, written once, used on every channel. The versions below fit the usual field lengths.")}</p>
          <form action={descriptionAction.bind(null, id)} className="desc">
            <textarea className="ctl" name="descriere" rows={5} defaultValue={l.descriere} aria-label={t("Descrierea evenimentului", "Event description")} />
            <div className="desc-r">
              <label className="fld"><span>{t("Vârsta minimă", "Minimum age")}</span><input className="ctl" name="varsta" defaultValue={l.varsta ?? ""} placeholder={t("ex. 18+", "e.g. 18+")} /></label>
              <label className="fld"><span>{t("Deschiderea porților", "Doors open")}</span><input className="ctl" name="deschidere" defaultValue={l.deschidere ?? ""} placeholder={t("ex. 19:00", "e.g. 19:00")} /></label>
              <button className="btn">{t("Salvează descrierea", "Save description")}</button>
            </div>
          </form>
          <div className="vars">
            {vs.map((v) => (
              <div key={v.id} className="var">
                <span>{v.label} <em>{v.text.length}/{v.max}</em></span>
                <p>{v.text}</p>
                <CopyButton text={v.text} />
              </div>
            ))}
          </div>
        </div>
      </div>

      <div className="panel">
        <div className="ph2"><h3>{t("Canalele: de la cerere la live", "Channels: from request to live")}</h3><div className="r"><span className="sub">{t("live = biletele se vând; linkul public devine link de tracking în Marketing", "live = tickets are selling; the public link becomes a tracking link in Marketing")}</span></div></div>
        <div className="scroll">
          <table className="dt chs">
            <thead><tr><th className="l">{t("Canal", "Channel")}</th><th className="l">{t("Stadiu", "Status")}</th><th className="l">{t("Lipsește", "Missing")}</th><th className="l">{t("Link de bilete", "Ticket link")}</th><th>{t("Clicuri", "Clicks")}</th><th className="l">{t("Schimbă", "Change")}</th></tr></thead>
            <tbody>
              {views.map((v) => (
                <tr key={v.channel.id}>
                  <td className="l"><b className="pn" style={{ ["--c" as string]: v.channel.color ?? "var(--accent)" }}>{v.channel.name}</b>{v.pub.at ? <span className="sub2">{dayMonth(v.pub.at)}</span> : null}</td>
                  <td className="l"><span className={`tag ${TONE[v.pub.status]}`}>{statusLabel(v.pub.status)}</span>{v.pub.motiv ? <span className="sub2">{v.pub.motiv}</span> : null}</td>
                  <td className="l">{v.missing.length ? <span className="sub2" style={{ color: "var(--amb)" }}>{v.missing.join(", ")}</span> : <span className="sub2">{t("complet", "complete")}</span>}</td>
                  <td className="l">{v.pub.url ? <a href={v.pub.url} target="_blank" rel="noreferrer" className="sub2">{v.pub.url.replace(/^https?:\/\//, "").slice(0, 38)}</a> : "—"}{v.link ? <span className="sub2">hubstage /l/{v.link.code}</span> : null}</td>
                  <td>{v.link ? lei(v.link.clicks) : "—"}</td>
                  <td className="l">
                    <form className="st" action={channelStatusAction.bind(null, id, v.channel.id)}>
                      <select className="ctl" name="status" defaultValue={v.pub.status} aria-label={t(`Stadiul pe ${v.channel.name}`, `Status on ${v.channel.name}`)}>
                        {(["ceruta", "configurata", "live", "respinsa"] as const).map((s) => <option key={s} value={s}>{statusLabel(s)}</option>)}
                      </select>
                      <input className="ctl" name="url" defaultValue={v.pub.url ?? ""} placeholder={t("https://… (pentru live)", "https://… (for live)")} aria-label={t("Linkul public de bilete", "Public ticket link")} />
                      <button className="btn sm ghost">{t("Salvează", "Save")}</button>
                    </form>
                  </td>
                </tr>
              ))}
              {!views.length ? <tr><td className="l sub" colSpan={6}>{t("Niciun canal de ticketing. Adaugă platformele la ", "No ticketing channels yet. Add platforms under ")}<Link href={`/evenimente/${id}/canale`}>{t("Canale", "Channels")}</Link>.</td></tr> : null}
            </tbody>
          </table>
        </div>
      </div>

      {views.length ? (
        <div className="panel">
          <div className="ph2"><h3>{t("Câte bilete pe fiecare canal", "Tickets per channel")}</h3><div className="r"><span className="sub">{t("cota fiecărei platforme, vândut din ea și ritmul din ultimele 14 zile", "each platform's allocation, how much it sold and the pace over the last 14 days")}</span></div></div>
          <form action={quotaAction.bind(null, id)}>
            <table className="dt">
              <thead><tr><th className="l">{t("Canal", "Channel")}</th><th>{t("Cotă", "Allocation")}</th><th>{t("Vândut", "Sold")}</th><th>{t("Din cotă", "Of allocation")}</th><th>{t("Pe zi (14 zile)", "Per day (14 days)")}</th><th>{t("Estimat până la eveniment", "Expected by the event")}</th><th className="l">{t("Cota se termină", "Runs out")}</th></tr></thead>
              <tbody>
                {alloc.rows.map((r) => (
                  <tr key={r.id}>
                    <td className="l">{r.name}</td>
                    <td><input className="ctl q" name={`cota:${r.id}`} defaultValue={r.cota ?? ""} placeholder={t("fără", "none")} inputMode="numeric" aria-label={t(`Cota ${r.name}`, `${r.name} allocation`)} /></td>
                    <td>{lei(r.sold)}</td>
                    <td>{r.pct == null ? "—" : <><span className="mini"><i style={{ width: `${r.pct}%` }} /></span>{r.pct}%</>}</td>
                    <td>{num1(r.rate14)}</td>
                    <td>+{lei(r.expected)}</td>
                    <td className="l">{r.soldOutIn == null ? <span className="sub2">—</span> : r.soldOutIn === 0 ? <span className="tag bad">{t("epuizată", "used up")}</span> : r.soldOutIn <= daysLeft ? <span className="tag warn">{t(`în ~${r.soldOutIn} zile`, `in ~${r.soldOutIn} days`)}</span> : <span className="sub2">{t("nu înainte de eveniment", "not before the event")}</span>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div className="q-f"><span className="sub">{t(`Suma cotelor nu trebuie să depășească capacitatea (${event.capacity ? lei(event.capacity) : "—"}), altfel același loc se poate vinde de două ori.`, `Allocations shouldn't add up to more than the capacity (${event.capacity ? lei(event.capacity) : "—"}), or the same seat could be sold twice.`)}</span><button className="btn sm">{t("Salvează cotele", "Save allocations")}</button></div>
          </form>
          {alloc.moves.length ? (
            <div className="moves">
              {alloc.moves.map((m) => (
                <div key={`${m.from}-${m.to}`} className="move">
                  <div><b>{t(`Mută ${lei(m.tickets)} bilete de la ${name(m.from)} la ${name(m.to)}`, `Move ${lei(m.tickets)} tickets from ${name(m.from)} to ${name(m.to)}`)}</b><span className="sub">{m.why}</span></div>
                  <form action={moveQuotaAction.bind(null, id, m.from, m.to, m.tickets)}><button className="btn sm">{t("Mută", "Move")}</button></form>
                </div>
              ))}
            </div>
          ) : alloc.rows.length && alloc.rows.every((r) => r.soldOutIn != null && r.soldOutIn <= daysLeft) ? (
            <p className="sub" style={{ marginTop: 8 }}>{(() => { const d = Math.max(0, daysLeft - Math.max(...alloc.rows.map((r) => r.soldOutIn ?? 0))); return t(`Toate canalele rămân fără cotă înainte de eveniment: la ritmul de acum sala se vinde cu ~${d} zile înainte. E momentul pentru următorul val de preț, nu pentru mutat bilete.`, `Every channel runs out before the event: at this pace the venue sells out ~${d} days early. Time for the next price tier, not for moving tickets.`); })()}</p>
          ) : views.some((v) => v.pub.cota != null) ? <p className="sub" style={{ marginTop: 8 }}>{t("Cotele arată echilibrate față de ritmul fiecărui canal.", "Allocations look balanced against each channel's pace.")}</p> : null}
        </div>
      ) : null}
    </section>
  );
}
