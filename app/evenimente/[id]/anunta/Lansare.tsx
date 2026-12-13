import Link from "next/link";
import type { EventRow } from "@/server/events";
import { allocation, channelViews, checksFor, listing, statusLabel, variants } from "@/server/publicare";
import { daysBetween, dayMonth, lei } from "@/components/format";
import { CopyButton } from "@/components/CopyButton";
import { channelStatusAction, descriptionAction, moveQuotaAction, quotaAction, simulateRepliesAction } from "./actions";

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
  const pack = [`${l.titlu}`, `${l.data} ${l.ora} · ${[l.loc, l.oras].filter(Boolean).join(", ")}`, l.descriere, ...l.categorii.map((c) => `${c.nume}: ${lei(c.pret)} ${c.moneda === "RON" ? "lei" : c.moneda}${c.locuri ? ` (${lei(c.locuri)} locuri)` : ""}`)].join("\n");

  return (
    <section id="lansare" className="lans">
      <div className="panel lans-card">
        <div>
          <span className="sub">{live === views.length && views.length ? "Live peste tot" : "Canale live"}</span>
          <b className="big-l">{live}<small> din {views.length}</small></b>
        </div>
        <div className="lans-ch">
          {views.map((v) => (
            <div key={v.channel.id} className={`lc ${TONE[v.pub.status] ?? ""}`}>
              <span><i />{v.channel.name}</span>
              <b>{v.pub.status === "live" ? `${lei(v.sold)} bilete` : statusLabel(v.pub.status)}</b>
            </div>
          ))}
        </div>
        <div className="lans-steps">
          {blocking.length ? <span className="tag bad">{blocking.length} de rezolvat înainte de publicare</span> : live < views.length ? <span className="tag ok">gata de publicare</span> : null}
          {warn.length ? <span className="tag warn">{warn.length} recomandări</span> : null}
          {views.some((v) => v.pub.status === "ceruta") ? (
            <form action={simulateRepliesAction.bind(null, id)}><button className="btn sm">Simulează răspunsurile platformelor</button></form>
          ) : null}
        </div>
      </div>

      <div className="lans-g">
        <div className="panel">
          <div className="ph2"><h3>Înainte de publicare</h3></div>
          <ul className="checks">
            {checks.map((c) => <li key={c.id} className={c.ok ? "ok" : c.level === "blocheaza" ? "bad" : "warn"}><i />{c.text}</li>)}
          </ul>
          <p className="sub" style={{ marginTop: 8 }}>Comisionul și termenul de plată se trec la <Link href={`/evenimente/${id}/canale`}>Canale</Link>, respectiv <Link href={`/evenimente/${id}/bani#termeni`}>Bani</Link>.</p>
        </div>

        <div className="panel">
          <div className="ph2">
            <h3>Pachetul de listare</h3>
            <div className="r">
              <CopyButton text={pack} label="Copiază tot" />
              <a className="btn sm" href={`/evenimente/${id}/anunta/listare`}>JSON</a>
              <a className="btn sm" href={`/evenimente/${id}/anunta/listare?f=csv`}>CSV</a>
            </div>
          </div>
          <p className="sub">Un singur text, scris o dată, folosit pe toate canalele. Variantele de mai jos respectă lungimile obișnuite ale câmpurilor.</p>
          <form action={descriptionAction.bind(null, id)} className="desc">
            <textarea className="in" name="descriere" rows={5} defaultValue={l.descriere} aria-label="Descrierea evenimentului" />
            <div className="desc-r">
              <label className="fl">Vârsta minimă<input className="in" name="varsta" defaultValue={l.varsta ?? ""} placeholder="ex. 18+" /></label>
              <label className="fl">Deschiderea porților<input className="in" name="deschidere" defaultValue={l.deschidere ?? ""} placeholder="ex. 19:00" /></label>
              <button className="btn">Salvează descrierea</button>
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
        <div className="ph2"><h3>Canalele: de la cerere la live</h3><div className="r"><span className="sub">live = biletele se vând; linkul public devine link de tracking în Marketing</span></div></div>
        <div className="scroll">
          <table className="dt chs">
            <thead><tr><th className="l">Canal</th><th className="l">Stadiu</th><th className="l">Lipsește</th><th className="l">Link de bilete</th><th>Clicuri</th><th className="l">Schimbă</th></tr></thead>
            <tbody>
              {views.map((v) => (
                <tr key={v.channel.id}>
                  <td className="l"><i className="dot" style={{ background: v.channel.color ?? "var(--accent)" }} />{v.channel.name}{v.pub.at ? <span className="sub2">{dayMonth(v.pub.at)}</span> : null}</td>
                  <td className="l"><span className={`tag ${TONE[v.pub.status]}`}>{statusLabel(v.pub.status)}</span>{v.pub.motiv ? <span className="sub2">{v.pub.motiv}</span> : null}</td>
                  <td className="l">{v.missing.length ? <span className="sub2" style={{ color: "var(--amb)" }}>{v.missing.join(", ")}</span> : <span className="sub2">complet</span>}</td>
                  <td className="l">{v.pub.url ? <a href={v.pub.url} target="_blank" rel="noreferrer" className="sub2">{v.pub.url.replace(/^https?:\/\//, "").slice(0, 38)}</a> : "—"}{v.link ? <span className="sub2">hubstage /l/{v.link.code}</span> : null}</td>
                  <td>{v.link ? lei(v.link.clicks) : "—"}</td>
                  <td className="l">
                    <form className="st" action={channelStatusAction.bind(null, id, v.channel.id)}>
                      <select name="status" defaultValue={v.pub.status} aria-label={`Stadiul pe ${v.channel.name}`}>
                        <option value="ceruta">cerută</option><option value="configurata">configurată</option><option value="live">live</option><option value="respinsa">respinsă</option>
                      </select>
                      <input name="url" defaultValue={v.pub.url ?? ""} placeholder="https://… (pentru live)" aria-label="Linkul public de bilete" />
                      <button className="btn sm">Salvează</button>
                    </form>
                  </td>
                </tr>
              ))}
              {!views.length ? <tr><td className="l sub" colSpan={6}>Niciun canal de ticketing. Adaugă platformele la <Link href={`/evenimente/${id}/canale`}>Canale</Link>.</td></tr> : null}
            </tbody>
          </table>
        </div>
      </div>

      {views.length ? (
        <div className="panel">
          <div className="ph2"><h3>Câte bilete pe fiecare canal</h3><div className="r"><span className="sub">cota fiecărei platforme, vândut din ea și ritmul din ultimele 14 zile</span></div></div>
          <form action={quotaAction.bind(null, id)}>
            <table className="dt">
              <thead><tr><th className="l">Canal</th><th>Cotă</th><th>Vândut</th><th>Din cotă</th><th>Pe zi (14 zile)</th><th>Estimat până la eveniment</th><th className="l">Cota se termină</th></tr></thead>
              <tbody>
                {alloc.rows.map((r) => (
                  <tr key={r.id}>
                    <td className="l">{r.name}</td>
                    <td><input className="in q" name={`cota:${r.id}`} defaultValue={r.cota ?? ""} placeholder="fără" inputMode="numeric" aria-label={`Cota ${r.name}`} /></td>
                    <td>{lei(r.sold)}</td>
                    <td>{r.pct == null ? "—" : <><span className="mini"><i style={{ width: `${r.pct}%` }} /></span>{r.pct}%</>}</td>
                    <td>{(Math.round(r.rate14 * 10) / 10).toLocaleString("ro-RO")}</td>
                    <td>+{lei(r.expected)}</td>
                    <td className="l">{r.soldOutIn == null ? <span className="sub2">—</span> : r.soldOutIn === 0 ? <span className="tag bad">epuizată</span> : r.soldOutIn <= daysLeft ? <span className="tag warn">în ~{r.soldOutIn} zile</span> : <span className="sub2">nu înainte de eveniment</span>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div className="q-f"><span className="sub">Suma cotelor nu trebuie să depășească capacitatea ({event.capacity ? lei(event.capacity) : "—"}), altfel același loc se poate vinde de două ori.</span><button className="btn sm">Salvează cotele</button></div>
          </form>
          {alloc.moves.length ? (
            <div className="moves">
              {alloc.moves.map((m) => (
                <div key={`${m.from}-${m.to}`} className="move">
                  <div><b>Mută {lei(m.tickets)} bilete de la {name(m.from)} la {name(m.to)}</b><span className="sub">{m.why}</span></div>
                  <form action={moveQuotaAction.bind(null, id, m.from, m.to, m.tickets)}><button className="btn sm">Mută</button></form>
                </div>
              ))}
            </div>
          ) : alloc.rows.length && alloc.rows.every((r) => r.soldOutIn != null && r.soldOutIn <= daysLeft) ? (
            <p className="sub" style={{ marginTop: 8 }}>Toate canalele rămân fără cotă înainte de eveniment: la ritmul de acum sala se vinde cu ~{Math.max(0, daysLeft - Math.max(...alloc.rows.map((r) => r.soldOutIn ?? 0)))} zile înainte. E momentul pentru următorul val de preț, nu pentru mutat bilete.</p>
          ) : views.some((v) => v.pub.cota != null) ? <p className="sub" style={{ marginTop: 8 }}>Cotele arată echilibrate față de ritmul fiecărui canal.</p> : null}
        </div>
      ) : null}
    </section>
  );
}
