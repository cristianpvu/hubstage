import { FIELDS, attribution, autoMap, campaigns, links, render, splitRows, type Field, type ImportRow, type Mapping } from "@/server/marketing";
import { dayMonth, lei, lei2, num1 } from "@/components/format";
import { campaignAction, confirmImportAction, linkAction, spendAction } from "./actions";

// Bucățile comune ale ecranelor Marketing (eveniment și organizator).

const pct = (x: number | null) => (x == null ? "—" : `${num1(x * 100)}%`);

/** Vânzările pe surse: bare + tabel cu clicuri, comenzi, venit, conversie, buget, ROAS, cost pe bilet. */
export function Attribution({ owner, eventId, back }: { owner: number; eventId?: string; back: string }) {
  const a = attribution(owner, eventId);
  const max = Math.max(1, ...a.rows.map((r) => r.revenue));
  const total = a.rows.reduce((s, r) => s + r.revenue, 0) + a.unattributed.revenue;
  const ls = links(owner, eventId);
  return (
    <section className="panel" id="atribuire">
      <div className="ph2"><h3>De unde vin vânzările</h3><div className="r"><span className="sub">din exporturile platformelor (utm, cod promo) și clicurile pe linkurile HubStage</span></div></div>
      {a.rows.length ? (
        <>
          <div className="bars">
            {a.rows.slice(0, 8).map((r) => (
              <div key={r.key}><span>{r.source}{r.campaign ? <span className="sub"> · {r.campaign}</span> : null}</span><i style={{ width: `${(r.revenue / max) * 100}%` }} /><em>{lei(Math.round(r.revenue))} lei</em></div>
            ))}
          </div>
          <div className="scroll">
            <table className="dt">
              <thead><tr><th className="l">Sursă · campanie</th><th>Clicuri</th><th>Comenzi</th><th>Bilete</th><th>Venit</th><th>Conversie</th><th>Venit/clic</th><th>Buget</th><th>ROAS</th><th>Cost/bilet</th></tr></thead>
              <tbody>
                {a.rows.map((r) => {
                  const link = ls.find((l) => (l.utm_source ?? "") === r.source && (l.utm_campaign ?? "") === (r.campaign ?? ""));
                  return (
                    <tr key={r.key}>
                      <td className="l">{r.source}<span className="sub2">{[r.medium, r.campaign].filter(Boolean).join(" · ")}</span></td>
                      <td>{lei(r.clicks)}</td><td>{lei(r.orders)}</td><td>{lei(r.tickets)}</td><td>{lei(Math.round(r.revenue))}</td>
                      <td>{pct(r.conv)}</td><td>{r.rpc == null ? "—" : `${lei2(r.rpc)}`}</td>
                      <td>
                        {link ? (
                          <form action={spendAction.bind(null, link.id)} className="row" style={{ justifyContent: "flex-end", flexWrap: "nowrap" }}>
                            <input type="hidden" name="back" value={back} />
                            <input type="number" name="spend" min="0" step="1" defaultValue={r.spend ?? ""} placeholder="lei" className="w80" aria-label={`Buget ${r.source}`} />
                            <button className="btn ghost" style={{ padding: "6px 10px" }}>✓</button>
                          </form>
                        ) : r.spend == null ? "—" : lei(r.spend)}
                      </td>
                      <td style={r.roas != null ? { color: r.roas >= 3 ? "var(--ok)" : r.roas < 1 ? "var(--bad)" : undefined } : undefined}>{r.roas == null ? "—" : `${num1(r.roas)}×`}</td>
                      <td>{r.cpt == null ? "—" : `${lei2(r.cpt)} lei`}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <p className="note">
            Fără sursă: {lei(a.unattributed.orders)} comenzi, {lei(Math.round(a.unattributed.revenue))} lei ({total ? Math.round((a.unattributed.revenue / total) * 100) : 0}% din venitul atribuibil). Pune linkuri HubStage în fiecare postare și reclamă ca să scadă.
            ROAS = venit / buget; peste 3× e sănătos pentru bilete, sub 1× pierzi bani pe reclamă.
          </p>
          {a.promo.length ? (
            <table className="dt" style={{ marginTop: 10 }}>
              <thead><tr><th className="l">Cod promo</th><th>Comenzi</th><th>Bilete</th><th>Venit</th></tr></thead>
              <tbody>{a.promo.map((p) => <tr key={p.code}><td className="l">{p.code}</td><td>{p.orders}</td><td>{p.tickets}</td><td>{lei(Math.round(p.revenue))}</td></tr>)}</tbody>
            </table>
          ) : null}
        </>
      ) : <p className="sub">Încă nu avem surse: importă exportul de cumpărători (cu coloanele utm) sau creează linkuri de tracking.</p>}
    </section>
  );
}

/** Linkurile de tracking: un link scurt HubStage pentru fiecare postare / reclamă, către orice platformă. */
export function Links({ owner, eventId, back, origin, defaultTarget }: { owner: number; eventId?: string; back: string; origin: string; defaultTarget?: string }) {
  const ls = links(owner, eventId);
  return (
    <section className="panel" id="linkuri">
      <div className="ph2"><h3>Linkuri de tracking</h3><div className="r"><span className="tag">{ls.length}</span></div></div>
      <form action={linkAction} className="row" style={{ alignItems: "flex-end" }}>
        <input type="hidden" name="back" value={back} />
        {eventId ? <input type="hidden" name="event" value={eventId} /> : null}
        <label className="f">Nume<input type="text" name="label" placeholder="Story Instagram, afiș stradal…" className="w180" required /></label>
        <label className="f">Pagina de bilete (orice platformă)<input type="url" name="target" defaultValue={defaultTarget} placeholder="https://…" className="w260" required /></label>
        <label className="f">Sursă<select name="source" defaultValue="instagram">{["instagram", "facebook", "tiktok", "google", "youtube", "newsletter", "radio", "afis", "influencer", "partener"].map((s) => <option key={s}>{s}</option>)}</select></label>
        <label className="f">Mediu<select name="medium" defaultValue="social">{["social", "paid", "cpc", "email", "offline", "referral"].map((s) => <option key={s}>{s}</option>)}</select></label>
        <label className="f">Campanie<input type="text" name="campaign" placeholder="lansare" className="w120" /></label>
        <label className="f">Buget (lei)<input type="number" name="spend" min="0" className="w80" /></label>
        <button className="btn">Creează link</button>
      </form>
      {ls.length ? (
        <div className="scroll" style={{ marginTop: 12 }}>
          <table className="dt">
            <thead><tr><th className="l">Link</th><th className="l">Scurt</th><th className="l">UTM</th><th>Clicuri</th><th>Buget</th></tr></thead>
            <tbody>
              {ls.slice(0, 12).map((l) => (
                <tr key={l.id}>
                  <td className="l">{l.label}<span className="sub2">{new URL(l.target).host}</span></td>
                  <td className="l"><span className="link">{origin}/l/{l.code}</span></td>
                  <td className="l"><span className="sub2">{[l.utm_source, l.utm_medium, l.utm_campaign].filter(Boolean).join(" / ")}</span></td>
                  <td><b>{lei(l.clicks)}</b></td>
                  <td>{l.spend == null ? "—" : `${lei(l.spend)} lei`}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
      <p className="note">Linkul scurt numără clicul la noi și trimite la pagina de bilete cu UTM-urile adăugate, deci platforma raportează vânzarea pe sursa corectă. Merge cu orice platformă, inclusiv site-ul tău.</p>
    </section>
  );
}

export type SegOption = { value: string; label: string; size: number; consent: number };

/** Compunerea unui newsletter: segment, subiect, mesaj cu {prenume} {eveniment} {link}, previzualizare, trimitere simulată. */
export function Campaigns({ owner, eventId, eventName, back, options, sample, defaultTarget, now, hidden }: {
  owner: number; eventId?: string; eventName?: string; back: string; options: SegOption[]; sample: string | null; defaultTarget?: string; now: string;
  /** Filtrele curente (pagina de segmente), trimise cu formularul pentru opțiunea „filtrul de mai sus”. */
  hidden?: Record<string, string>;
}) {
  const cs = campaigns(owner, eventId);
  const body = `Salut, {prenume}!\n\n${eventName ? `Ne vedem la {eveniment}? ` : ""}Biletele sunt aici: {link}\n\nEchipa`;
  return (
    <section className="panel" id="campanii">
      <div className="ph2"><h3>Newsletter</h3><div className="r"><span className="sub">pleacă doar către cei cu consimțământ · în demo nu se trimite nimic</span></div></div>
      <div className="g2" style={{ marginBottom: 0 }}>
        <form action={campaignAction} className="stack" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          <input type="hidden" name="back" value={back} />
          {eventId ? <input type="hidden" name="event" value={eventId} /> : null}
          {Object.entries(hidden ?? {}).map(([k, v]) => <input key={k} type="hidden" name={`f_${k}`} value={v} />)}
          <label className="f">Către
            <select name="segment">
              {options.map((o) => <option key={o.value} value={o.value}>{o.label} · {lei(o.consent)} cu consimțământ din {lei(o.size)}</option>)}
            </select>
          </label>
          <label className="f">Subiect<input type="text" name="subject" defaultValue={eventName ? `Ultimele bilete la ${eventName}` : ""} required /></label>
          <label className="f">Mesaj<textarea name="body" rows={6} defaultValue={body} /></label>
          <div className="row">
            <label className="f">Link în mesaj ({"{link}"})<input type="url" name="target" defaultValue={defaultTarget} placeholder="https://…" className="w260" /></label>
            <label className="f">Programează<input type="date" name="schedule" min={now} /></label>
          </div>
          <div><button className="btn">Trimite (simulat)</button></div>
        </form>
        <div>
          <div className="preview"><b>Previzualizare</b>{render(body, { prenume: sample, eveniment: eventName ?? "", link: "https://hubstage…/l/abc123" })}</div>
          <p className="note">Linkul din mesaj devine automat un link de tracking (sursa „newsletter”), așa că vezi câte clicuri și vânzări aduce campania.</p>
        </div>
      </div>
      {cs.length ? (
        <table className="dt" style={{ marginTop: 14 }}>
          <thead><tr><th className="l">Campanie</th><th className="l">Segment</th><th className="l">Stare</th><th>Destinatari</th><th>Excluși</th><th>Clicuri</th></tr></thead>
          <tbody>
            {cs.slice(0, 10).map((c) => (
              <tr key={c.id}>
                <td className="l">{c.subject}<span className="sub2">{c.sent_at ? dayMonth(c.sent_at) : c.scheduled_for ? `programată ${dayMonth(c.scheduled_for)}` : ""}</span></td>
                <td className="l">{c.segment_name}</td>
                <td className="l"><span className={`tag ${c.status === "trimisa" ? "ok" : "warn"}`}>{c.status === "trimisa" ? "trimisă" : c.status === "programata" ? "programată" : "ciornă"}</span>{c.simulated ? <span className="sub2">simulat</span> : null}</td>
                <td>{lei(c.recipients)}</td><td>{lei(c.excluded)}</td><td>{c.link_id ? lei(c.clicks) : "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : null}
    </section>
  );
}

/** Previzualizarea unui import: coloanele recunoscute automat, corectabile, și primele rânduri. */
export function ImportPreview({ imp, back }: { imp: ImportRow; back: string }) {
  const rows = splitRows(imp.raw ?? "");
  const { header, mapping: auto } = autoMap(rows);
  const mapping = { ...auto, ...(JSON.parse(imp.mapping) as Mapping) };
  const head = rows[header] ?? [];
  return (
    <form action={confirmImportAction.bind(null, imp.id)}>
      <input type="hidden" name="back" value={back} />
      <p className="sub">„{imp.file_name}”: {lei(Math.max(0, rows.length - header - 1))} rânduri. Am recunoscut coloanele de mai jos; corectează ce nu se potrivește.</p>
      <div className="map">
        {(Object.keys(FIELDS) as Field[]).map((f) => (
          <label key={f} className="f">{FIELDS[f]}{f === "email" ? " *" : ""}
            <select name={`col_${f}`} defaultValue={mapping[f] ?? ""}>
              <option value="">—</option>
              {head.map((h, i) => <option key={i} value={i}>{h || `coloana ${i + 1}`}</option>)}
            </select>
          </label>
        ))}
      </div>
      <div className="scroll">
        <table className="dt">
          <thead><tr>{head.map((h, i) => <th key={i} className="l">{h}</th>)}</tr></thead>
          <tbody>{rows.slice(header + 1, header + 4).map((r, i) => <tr key={i}>{head.map((_, j) => <td key={j} className="l">{r[j]}</td>)}</tr>)}</tbody>
        </table>
      </div>
      <p className="note">Unim cumpărătorii după email între platforme. Consimțământul dat o dată rămâne; cine nu l-a dat nu primește newslettere.</p>
      <button className="btn" style={{ marginTop: 8 }}>Importă</button>
    </form>
  );
}

/** Masca unei adrese în liste: „an***@example.com” (datele complete rămân doar pentru trimitere). */
export const mask = (email: string) => email.replace(/^(.{2})[^@]*/, "$1***");
