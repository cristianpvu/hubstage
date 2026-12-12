import Link from "next/link";
import "../../../styles/pages/rapoarte.css";
import { Header } from "@/components/Header";
import { requireEvent, pill } from "@/server/events";
import { decont } from "@/server/calc/decont";
import { allPlatforms, extractionOf, reports, type ReportRow } from "@/server/calc/sales";
import { dayMonth, lei } from "@/components/format";
import { today } from "@/server/legal/rules";
import { DropForm } from "./DropForm";
import { confirmReport, reextractReport, rejectReport, uploadReports } from "./actions";

export const dynamic = "force-dynamic";

const TY: Record<string, string> = { link: "LINK", pdf: "PDF", xls: "XLS", captura: "PNG" };
const KIND: Record<string, string> = { link: "link public", pdf: "PDF", xls: "Excel", captura: "captură de ecran" };
const PAGE = 10;

/** Textul sursă cu marcaje: [[sigur]] și {{nesigur}}. */
function Marked({ line }: { line: string }) {
  const parts = line.split(/(\[\[.*?\]\]|\{\{.*?\}\})/g);
  return <>{parts.map((p, i) => p.startsWith("[[") ? <span key={i} className="hl">{p.slice(2, -2)}</span> : p.startsWith("{{") ? <span key={i} className="hl w">{p.slice(2, -2)}</span> : p)}</>;
}

export default async function Rapoarte({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ f?: string; raport?: string; q?: string; p?: string }> }) {
  const { id } = await params;
  const sp = await searchParams;
  const event = await requireEvent(id);
  const platforms = allPlatforms();
  const pl = (pid: string) => platforms.find((p) => p.id === pid);
  const color = (pid: string) => pl(pid)?.color ?? "var(--accent)";
  const all = reports({ eventId: id });
  const dec = decont(event);
  // „cu diferențe”: rapoartele pe care decontul le-a găsit cu comision greșit
  const badReports = new Set(dec.payouts.filter((p) => (p.diff ?? 0) < -0.5 && p.reportId).map((p) => p.reportId));
  const isBad = (r: ReportRow) => badReports.has(r.id);
  const review = all.filter((r) => r.status === "de_verificat");
  const f = sp.f === "verificat" || sp.f === "diferente" ? sp.f : "toate";
  const q = (sp.q ?? "").trim().toLowerCase();
  const filtered = all.filter((r) => (f === "toate" || (f === "verificat" ? r.status === "de_verificat" : isBad(r))) && (!q || (r.file_path ?? "").toLowerCase().includes(q)));
  const page = Math.max(1, Number(sp.p) || 1);
  const pages = Math.max(1, Math.ceil(filtered.length / PAGE));
  const rows = filtered.slice((page - 1) * PAGE, page * PAGE);

  const sel = all.find((r) => String(r.id) === sp.raport) ?? review[0] ?? null;
  const ex = sel ? extractionOf(sel) : null;
  const pending = !!(ex as { pending?: boolean } | null)?.pending;
  const recent = [...new Map([...all].reverse().map((r) => [r.platform_id, r])).values()].sort((a, b) => b.received_at.localeCompare(a.received_at) || b.id - a.id).slice(0, 4);
  if (sel && !recent.some((r) => r.id === sel.id)) recent.unshift(sel);
  const now = today();
  const when = (iso: string) => (iso.slice(0, 10) === now ? `azi, ${iso.slice(11, 16)}` : dayMonth(iso));
  const title = (r: ReportRow) => (r.source_kind === "link" ? `${pl(r.platform_id)?.name} · link public` : r.file_path ?? `raport #${r.id}`);
  const lnk = (o: Record<string, string | number | undefined>) => {
    const u = new URLSearchParams();
    for (const [k, v] of Object.entries({ f: f === "toate" ? undefined : f, q: sp.q, ...o })) if (v !== undefined && v !== "") u.set(k, String(v));
    return `?${u}`;
  };

  // diferența dintre totalul citit și suma rândurilor, dacă extragerea a dat un total
  const totalLine = ex?.source_text?.find((l) => l.startsWith("TOTAL BRUT"));
  const readTotal = totalLine ? Number(totalLine.match(/\[\[([\d.]+)\]\]/)?.[1].replace(/\./g, "")) : null;

  return (
    <>
      {all.some((r) => (extractionOf(r) as { pending?: boolean }).pending && /coad|citește/.test(extractionOf(r).note ?? "")) ? <meta httpEquiv="refresh" content="4" /> : null}
      <Header event={pill(event)} active="rapoarte" />
      <div className="wrap pg-rapoarte">
        <div className="ph"><div><h1>Rapoarte</h1><p>Orice format: PDF, Excel, captură de ecran sau link. Le citim noi; tu confirmi ce nu e sigur.</p></div></div>
        <div className="toolbar">
          <div className="seg">
            <Link href={lnk({ f: undefined, p: undefined })} className={f === "toate" ? "on" : undefined}>Toate {all.length}</Link>
            <Link href={lnk({ f: "verificat", p: undefined })} className={f === "verificat" ? "on" : undefined}>De verificat {review.length}</Link>
            <Link href={lnk({ f: "diferente", p: undefined })} className={f === "diferente" ? "on" : undefined}>Cu diferențe {all.filter(isBad).length}</Link>
          </div>
          <span className="sp" />
          <form className="search" role="search">
            {f !== "toate" ? <input type="hidden" name="f" value={f} /> : null}
            <input name="q" defaultValue={sp.q ?? ""} placeholder="Caută fișier" aria-label="Caută fișier" />
          </form>
        </div>

        <div className="lay">
          <div>
            <DropForm action={uploadReports.bind(null, id)} platforms={platforms.map(({ id, name }) => ({ id, name }))} />
            <div className="files">
              {recent.map((r) => {
                const on = sel?.id === r.id;
                const e = extractionOf(r);
                const rv = r.status === "de_verificat";
                return (
                  <Link key={r.id} href={lnk({ raport: r.id })} className={`file${on ? " on" : ""}`}>
                    <span className="ty" style={{ background: color(r.platform_id) }}>{TY[r.source_kind] ?? "DOC"}</span>
                    <div>
                      <b>{title(r)}</b>
                      <span>{rv ? ((e as { pending?: boolean }).pending ? "așteaptă extragerea" : `${r.unsure || (e.fields ?? []).filter((x) => !x.sure).length} câmpuri de confirmat`) : `${KIND[r.source_kind] ?? r.source_kind} · ${lei(r.rows)} rânduri · ${when(r.received_at)}`}</span>
                      {rv && !(e as { pending?: boolean }).pending ? <div className="prog"><i /></div> : null}
                    </div>
                    {rv ? <span className="tag warn">verifică</span> : isBad(r) ? <span className="tag bad">comision</span> : <span className="tag ok">{lei(r.tickets)}</span>}
                  </Link>
                );
              })}
            </div>
          </div>

          {sel && ex ? (
            <form className="panel" action={confirmReport.bind(null, id, sel.id)}>
              <h3>{sel.status === "de_verificat" ? `Ce am citit din ${KIND[sel.source_kind] === "captură de ecran" ? "captura" : "raportul"} ${pl(sel.platform_id)?.name}` : `${title(sel)}`}</h3>
              <p className="s">
                {pending ? `${ex.note ?? "Raportul așteaptă extragerea."} Nimic nu intră în vânzări până nu confirmi.`
                  : ex.source_text ? "În stânga e documentul tău, în dreapta ce a înțeles AI-ul. Câmpurile portocalii au nevoie de un ochi omenesc."
                  : `${lei(sel.rows)} rânduri, ${lei(sel.tickets)} bilete, ${lei(sel.gross)} lei brut${ex.confidence ? `, încredere ${ex.confidence}%` : ""}.`}
              </p>
              {ex.source_text || ex.fields ? (
                <div className="ext" style={{ marginTop: 16 }}>
                  {ex.source_text ? (
                    <div className="src" data-title={`${pl(sel.platform_id)?.name} · ${KIND[sel.source_kind] ?? sel.source_kind}`}>
                      {ex.source_text.map((l, i) => <div key={i}><Marked line={l} /></div>)}
                    </div>
                  ) : <div />}
                  <div className="fields">
                    {(ex.fields ?? []).map((fl, i) => (
                      <div key={i} className={`fld${fl.sure ? "" : " w"}`}>
                        {fl.options ? (
                          <div>
                            <span>{fl.label}</span>
                            <div className="choice">
                              {fl.options.map((o) => <label key={o}><input type="radio" name={`choice_${i}`} value={o} defaultChecked={(fl.choice ?? fl.options![0]) === o} />{o}</label>)}
                            </div>
                          </div>
                        ) : <span>{fl.label}</span>}
                        <b>{fl.value}</b>
                        <span className="c">{fl.sure ? "sigur" : "nesigur"}</span>
                      </div>
                    ))}
                  </div>
                </div>
              ) : null}
              <div className="bar">
                <span className="sub">
                  {readTotal != null && Math.abs(readTotal - sel.gross) > 0.5
                    ? `Totalul din document (${lei(readTotal)}) diferă cu ${lei(Math.abs(readTotal - sel.gross))} lei de rânduri.`
                    : sel.status === "de_verificat" ? (pending ? "Poți respinge raportul dacă l-ai încărcat greșit." : `${lei(sel.rows)} rânduri, ${lei(sel.tickets)} bilete, ${lei(sel.gross)} lei.`)
                    : sel.status === "confirmat" ? `Confirmat. Intră în tablou, declarații și decont.` : "Respins. Nu intră în calcule."}
                </span>
                {sel.status === "de_verificat" ? (
                  <div className="acts">
                    <button className="btn ghost" formAction={rejectReport.bind(null, id, sel.id)}>Respinge</button>
                    {!pending ? <button className="btn" type="submit">Confirmă și adaugă</button> : null}
                    {sel.status === "de_verificat" ? <button className="btn ghost" type="submit" formAction={reextractReport.bind(null, id, sel.id)}>Citește din nou</button> : null}
                  </div>
                ) : null}
              </div>
            </form>
          ) : (
            <div className="panel">
              <h3>Niciun raport de verificat</h3>
              <p className="s">Când încarci un raport, aici vezi documentul alături de ce am citit din el și confirmi câmpurile nesigure.</p>
            </div>
          )}
        </div>

        <div className="panel" style={{ marginTop: 16 }}>
          <div className="ph2"><h3>Toate rapoartele importate</h3></div>
          <div className="scroll">
            <table className="dt">
              <thead><tr><th className="l">Fișier</th><th className="l">Platformă</th><th className="l s">Importat</th><th>Rânduri</th><th>Bilete</th><th>Brut</th><th>Încredere</th><th className="l">Stare</th></tr></thead>
              <tbody>
                {rows.map((r) => {
                  const e = extractionOf(r);
                  const conf = e.confidence ?? null;
                  return (
                    <tr key={r.id} className={sel?.id === r.id ? "sel" : undefined}>
                      <td><Link href={lnk({ raport: r.id, p: page > 1 ? page : undefined })}>{title(r)}</Link></td>
                      <td className="l"><i className="dot" style={{ background: color(r.platform_id) }} />{pl(r.platform_id)?.name}</td>
                      <td className="l">{when(r.received_at)}</td>
                      <td>{lei(r.rows)}</td>
                      <td>{lei(r.tickets)}</td>
                      <td>{lei(r.gross)}</td>
                      <td>{conf == null ? "—" : <><span className="mini"><i style={{ width: `${conf}%`, background: conf < 90 ? "var(--amb)" : "var(--ok)" }} /></span>{conf}%</>}</td>
                      <td className="l">
                        {r.status === "de_verificat" ? <span className="tag warn">de verificat</span>
                          : r.status === "respins" ? <span className="tag">respins</span>
                          : isBad(r) ? <span className="tag bad">comision</span>
                          : r.source_kind === "link" ? <span className="tag ok">sincronizat</span>
                          : <span className="tag ok">corect</span>}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <div className="pager">
            <span>{filtered.length ? `${(page - 1) * PAGE + 1}–${Math.min(filtered.length, page * PAGE)} din ${filtered.length} de rapoarte` : "Niciun raport"}</span>
            {pages > 1 ? (
              <div className="pg">
                <Link href={lnk({ p: Math.max(1, page - 1) })} aria-label="Pagina anterioară">‹</Link>
                {Array.from({ length: pages }, (_, i) => i + 1).map((x) => <Link key={x} href={lnk({ p: x })} className={x === page ? "on" : undefined}>{x}</Link>)}
                <Link href={lnk({ p: Math.min(pages, page + 1) })} aria-label="Pagina următoare">›</Link>
              </div>
            ) : null}
          </div>
        </div>
      </div>
    </>
  );
}
