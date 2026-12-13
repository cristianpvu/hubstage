import { FIELDS, fieldLabel, attribution, autoMap, campaigns, links, render, splitRows, type Field, type ImportRow, type Mapping } from "@/server/marketing";
import { dayMonth, lei, lei2, money, num1 } from "@/components/format";
import { t } from "@/i18n";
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
      <div className="ph2"><h3>{t("De unde vin vânzările", "Where sales come from")}</h3><div className="r"><span className="sub">{t("din exporturile platformelor (utm, cod promo) și clicurile pe linkurile HubStage", "from platform exports (utm, promo code) and clicks on HubStage links")}</span></div></div>
      {a.rows.length ? (
        <>
          <div className="bars">
            {a.rows.slice(0, 8).map((r) => (
              <div key={r.key}><span>{r.source}{r.campaign ? <span className="sub"> · {r.campaign}</span> : null}</span><i style={{ width: `${(r.revenue / max) * 100}%` }} /><em>{money(Math.round(r.revenue))}</em></div>
            ))}
          </div>
          <div className="scroll">
            <table className="dt">
              <thead><tr><th className="l">{t("Sursă · campanie", "Source · campaign")}</th><th>{t("Clicuri", "Clicks")}</th><th>{t("Comenzi", "Orders")}</th><th>{t("Bilete", "Tickets")}</th><th>{t("Venit", "Revenue")}</th><th>{t("Conversie", "Conversion")}</th><th>{t("Venit/clic", "Revenue/click")}</th><th>{t("Buget", "Budget")}</th><th>ROAS</th><th>{t("Cost/bilet", "Cost/ticket")}</th></tr></thead>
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
                            <input type="number" name="spend" min="0" step="1" defaultValue={r.spend ?? ""} placeholder={t("lei", "RON")} className="w80" aria-label={t(`Buget ${r.source}`, `${r.source} budget`)} />
                            <button className="btn ghost sm" aria-label={t("Salvează bugetul", "Save budget")}>✓</button>
                          </form>
                        ) : r.spend == null ? "—" : lei(r.spend)}
                      </td>
                      <td style={r.roas != null ? { color: r.roas >= 3 ? "var(--ok)" : r.roas < 1 ? "var(--bad)" : undefined } : undefined}>{r.roas == null ? "—" : `${num1(r.roas)}×`}</td>
                      <td>{r.cpt == null ? "—" : money(r.cpt, "RON", true)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <p className="note">
            {t(`Fără sursă: ${lei(a.unattributed.orders)} comenzi, ${money(Math.round(a.unattributed.revenue))} (${total ? Math.round((a.unattributed.revenue / total) * 100) : 0}% din venitul atribuibil). Pune linkuri HubStage în fiecare postare și reclamă ca să scadă. ROAS = venit / buget; peste 3× e sănătos pentru bilete, sub 1× pierzi bani pe reclamă.`,
              `No source: ${lei(a.unattributed.orders)} orders, ${money(Math.round(a.unattributed.revenue))} (${total ? Math.round((a.unattributed.revenue / total) * 100) : 0}% of attributable revenue). Put HubStage links in every post and ad to bring it down. ROAS = revenue / budget; above 3× is healthy for tickets, below 1× the ad loses money.`)}
          </p>
          {a.promo.length ? (
            <table className="dt" style={{ marginTop: 10 }}>
              <thead><tr><th className="l">{t("Cod promo", "Promo code")}</th><th>{t("Comenzi", "Orders")}</th><th>{t("Bilete", "Tickets")}</th><th>{t("Venit", "Revenue")}</th></tr></thead>
              <tbody>{a.promo.map((p) => <tr key={p.code}><td className="l">{p.code}</td><td>{p.orders}</td><td>{p.tickets}</td><td>{lei(Math.round(p.revenue))}</td></tr>)}</tbody>
            </table>
          ) : null}
        </>
      ) : <p className="sub">{t("Încă nu avem surse: importă exportul de cumpărători (cu coloanele utm) sau creează linkuri de tracking.", "No sources yet: import the buyer export (with the utm columns) or create tracking links.")}</p>}
    </section>
  );
}

/** Linkurile de tracking: un link scurt HubStage pentru fiecare postare / reclamă, către orice platformă. */
export function Links({ owner, eventId, back, origin, defaultTarget }: { owner: number; eventId?: string; back: string; origin: string; defaultTarget?: string }) {
  const ls = links(owner, eventId);
  return (
    <section className="panel" id="linkuri">
      <div className="ph2"><h3>{t("Linkuri de tracking", "Tracking links")}</h3><div className="r"><span className="tag">{ls.length}</span></div></div>
      <form action={linkAction} className="row" style={{ alignItems: "flex-end" }}>
        <input type="hidden" name="back" value={back} />
        {eventId ? <input type="hidden" name="event" value={eventId} /> : null}
        <label className="f">{t("Nume", "Name")}<input type="text" name="label" placeholder={t("Story Instagram, afiș stradal…", "Instagram story, street poster…")} className="w180" required /></label>
        <label className="f">{t("Pagina de bilete (orice platformă)", "Ticket page (any platform)")}<input type="url" name="target" defaultValue={defaultTarget} placeholder="https://…" className="w260" required /></label>
        <label className="f">{t("Sursă", "Source")}<select name="source" defaultValue="instagram">{["instagram", "facebook", "tiktok", "google", "youtube", "newsletter", "radio", "afis", "influencer", "partener"].map((s) => <option key={s}>{s}</option>)}</select></label>
        <label className="f">{t("Mediu", "Medium")}<select name="medium" defaultValue="social">{["social", "paid", "cpc", "email", "offline", "referral"].map((s) => <option key={s}>{s}</option>)}</select></label>
        <label className="f">{t("Campanie", "Campaign")}<input type="text" name="campaign" placeholder={t("lansare", "launch")} className="w120" /></label>
        <label className="f">{t("Buget (lei)", "Budget (RON)")}<input type="number" name="spend" min="0" className="w80" /></label>
        <button className="btn">{t("Creează link", "Create link")}</button>
      </form>
      {ls.length ? (
        <div className="scroll" style={{ marginTop: 12 }}>
          <table className="dt">
            <thead><tr><th className="l">Link</th><th className="l">{t("Scurt", "Short")}</th><th className="l">UTM</th><th>{t("Clicuri", "Clicks")}</th><th>{t("Buget", "Budget")}</th></tr></thead>
            <tbody>
              {ls.slice(0, 12).map((l) => (
                <tr key={l.id}>
                  <td className="l">{l.label}<span className="sub2">{new URL(l.target).host}</span></td>
                  <td className="l"><span className="link">{origin}/l/{l.code}</span></td>
                  <td className="l"><span className="sub2">{[l.utm_source, l.utm_medium, l.utm_campaign].filter(Boolean).join(" / ")}</span></td>
                  <td><b>{lei(l.clicks)}</b></td>
                  <td>{l.spend == null ? "—" : money(l.spend)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
      <p className="note">{t("Linkul scurt numără clicul la noi și trimite la pagina de bilete cu UTM-urile adăugate, deci platforma raportează vânzarea pe sursa corectă. Merge cu orice platformă, inclusiv site-ul tău.", "The short link counts the click with us and sends people to the ticket page with UTMs added, so the platform reports the sale under the right source. Works with any platform, including your own site.")}</p>
    </section>
  );
}

export type SegOption = { value: string; label: string; size: number; consent: number };

/** Compunerea unui newsletter: segment, subiect, mesaj cu {prenume} {eveniment} {link}, previzualizare și destinatarii în CSV. */
export function Campaigns({ owner, eventId, eventName, back, options, sample, defaultTarget, now, hidden }: {
  owner: number; eventId?: string; eventName?: string; back: string; options: SegOption[]; sample: string | null; defaultTarget?: string; now: string;
  /** Filtrele curente (pagina de segmente), trimise cu formularul pentru opțiunea „filtrul de mai sus”. */
  hidden?: Record<string, string>;
}) {
  const cs = campaigns(owner, eventId);
  const body = t(`Salut, {prenume}!\n\n${eventName ? `Ne vedem la {eveniment}? ` : ""}Biletele sunt aici: {link}\n\nEchipa`, `Hi {prenume}!\n\n${eventName ? `See you at {eveniment}? ` : ""}Tickets are here: {link}\n\nThe team`);
  return (
    <section className="panel" id="campanii">
      <div className="ph2"><h3>Newsletter</h3><div className="r"><span className="sub">{t("doar către cei cu consimțământ", "only to people who gave consent")}</span></div></div>
      <div className="g2" style={{ marginBottom: 0 }}>
        <form action={campaignAction} className="stack" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          <input type="hidden" name="back" value={back} />
          {eventId ? <input type="hidden" name="event" value={eventId} /> : null}
          {Object.entries(hidden ?? {}).map(([k, v]) => <input key={k} type="hidden" name={`f_${k}`} value={v} />)}
          <label className="f">{t("Către", "To")}
            <select name="segment">
              {options.map((o) => <option key={o.value} value={o.value}>{o.label} · {t(`${lei(o.consent)} cu consimțământ din ${lei(o.size)}`, `${lei(o.consent)} with consent of ${lei(o.size)}`)}</option>)}
            </select>
          </label>
          <label className="f">{t("Subiect", "Subject")}<input type="text" name="subject" defaultValue={eventName ? t(`Ultimele bilete la ${eventName}`, `Last tickets for ${eventName}`) : ""} required /></label>
          <label className="f">{t("Mesaj", "Message")}<textarea name="body" rows={6} defaultValue={body} /></label>
          <div className="row">
            <label className="f">{t("Link în mesaj", "Link in message")} ({"{link}"})<input type="url" name="target" defaultValue={defaultTarget} placeholder="https://…" className="w260" /></label>
            <label className="f">{t("Programează", "Schedule")}<input type="date" name="schedule" min={now} /></label>
          </div>
          <div><button className="btn">{t("Pregătește campania", "Prepare campaign")}</button></div>
        </form>
        <div>
          <div className="preview"><b>{t("Previzualizare", "Preview")}</b>{render(body, { prenume: sample, eveniment: eventName ?? "", link: "https://hubstage…/l/abc123" })}</div>
          <p className="note">{t("Linkul din mesaj devine automat un link de tracking (sursa „newsletter”), așa că vezi câte clicuri și vânzări aduce campania. Destinatarii se descarcă în CSV, pentru programul tău de newsletter.", "The link in the message automatically becomes a tracking link (source “newsletter”), so you see the clicks and sales the campaign brings. Recipients download as CSV for your newsletter tool.")}</p>
        </div>
      </div>
      {cs.length ? (
        <table className="dt" style={{ marginTop: 14 }}>
          <thead><tr><th className="l">{t("Campanie", "Campaign")}</th><th className="l">Segment</th><th className="l">{t("Stare", "Status")}</th><th>{t("Destinatari", "Recipients")}</th><th>{t("Excluși", "Excluded")}</th><th>{t("Clicuri", "Clicks")}</th><th /></tr></thead>
          <tbody>
            {cs.slice(0, 10).map((c) => (
              <tr key={c.id}>
                <td className="l">{c.subject}<span className="sub2">{c.sent_at ? dayMonth(c.sent_at) : c.scheduled_for ? t(`programată ${dayMonth(c.scheduled_for)}`, `scheduled ${dayMonth(c.scheduled_for)}`) : dayMonth(c.created_at)}</span></td>
                <td className="l">{c.segment_name}</td>
                <td className="l"><span className={`tag ${c.status === "trimisa" || c.status === "pregatita" ? "ok" : "warn"}`}>{c.status === "trimisa" ? t("trimisă", "sent") : c.status === "programata" ? t("programată", "scheduled") : c.status === "pregatita" ? t("gata de trimis", "ready to send") : t("ciornă", "draft")}</span></td>
                <td>{lei(c.recipients)}</td><td>{lei(c.excluded)}</td><td>{c.link_id ? lei(c.clicks) : "—"}</td>
                <td>{c.status !== "trimisa" ? <a className="btn ghost sm" href={`/marketing/campanie/${c.id}`}>CSV</a> : null}</td>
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
      <p className="sub">{t(`„${imp.file_name}”: ${lei(Math.max(0, rows.length - header - 1))} rânduri. Am recunoscut coloanele de mai jos; corectează ce nu se potrivește.`, `“${imp.file_name}”: ${lei(Math.max(0, rows.length - header - 1))} rows. We recognised the columns below; fix anything that doesn't match.`)}</p>
      <div className="map">
        {(Object.keys(FIELDS) as Field[]).map((f) => (
          <label key={f} className="f">{fieldLabel(f)}{f === "email" ? " *" : ""}
            <select name={`col_${f}`} defaultValue={mapping[f] ?? ""}>
              <option value="">—</option>
              {head.map((h, i) => <option key={i} value={i}>{h || t(`coloana ${i + 1}`, `column ${i + 1}`)}</option>)}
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
      <p className="note">{t("Unim cumpărătorii după email între platforme. Consimțământul dat o dată rămâne; cine nu l-a dat nu primește newslettere.", "We match buyers by email across platforms. Consent given once stays; anyone who hasn't given it gets no newsletters.")}</p>
      <button className="btn" style={{ marginTop: 8 }}>{t("Importă", "Import")}</button>
    </form>
  );
}

/** Masca unei adrese în liste: „an***@example.com” (datele complete rămân doar pentru trimitere). */
export const mask = (email: string) => email.replace(/^(.{2})[^@]*/, "$1***");
