import Link from "next/link";
import "../styles/pages/surse.css";
import { Header, type EventPill } from "@/components/Header";
import { getDb, json } from "@/server/db";
import { listRules } from "@/server/legal/rules";
import { aiAvailable, provider, providerLabel } from "@/server/ai";
import { workersOnline } from "@/server/ai-bridge";
import { AskBox } from "./AskBox";
import { verifyAction, proposeAction, syncAction, autoVerifyAllAction, runCycleAction } from "./actions";
import { CyclePanel } from "./CyclePanel";
import { CoveragePanel } from "./CoveragePanel";
import { lastCycle } from "@/server/legal/cycle";

type SourceView = { id: string; title: string; adapter: string; official_url: string | null; version_id: number | null; fetched_at: string | null; in_force_from: string | null; last_outcome: string | null; last_detail: string | null; last_at: string | null };

// Portalul nu consolidează imediat fiecare modificare. O sursă neconsolidată de peste un an primește avertisment.
function isStale(consolidatedOn: string | null): boolean {
  if (!consolidatedOn) return true;
  return Date.now() - new Date(consolidatedOn).getTime() > 365 * 24 * 3600 * 1000;
}

const STATUS: Record<string, string> = { verificat: "ok", propus: "warn", neverificat: "warn", de_reverificat: "bad" };

export function SurseView({ eroare, f, event }: { eroare?: string; f?: string; event?: EventPill }) {
  const base = event ? `/evenimente/${event.id}/surse` : "/surse";
  const db = getDb();
  const sources = db.prepare(
    `SELECT s.id, s.title, s.adapter, s.official_url, v.id version_id, v.fetched_at, v.in_force_from,
            r.outcome last_outcome, r.detail last_detail, r.started_at last_at
     FROM legal_sources s
     LEFT JOIN legal_source_versions v ON v.source_id = s.id AND v.is_current = 1
     LEFT JOIN legal_sync_runs r ON r.id = (SELECT MAX(id) FROM legal_sync_runs WHERE source_id = s.id)
     ORDER BY s.id`,
  ).all() as SourceView[];
  const rules = listRules();
  const counts = rules.reduce<Record<string, number>>((a, r) => ({ ...a, [r.status]: (a[r.status] ?? 0) + 1 }), {});
  const filter = f === "verificate" || f === "deverificat" ? f : "toate";
  const shown = rules.filter((r) => filter === "toate" || (filter === "verificate" ? r.status === "verificat" : r.status !== "verificat"));
  const synced = sources.filter((x) => x.version_id).length;
  const cycle = lastCycle();
  const pendingAmend = cycle?.amendments.length ?? 0;

  return (
    <>
      <Header event={event} active="surse" />
      <div className="wrap pg-surse">
        <div className="ph">
          <div>
            <h1>Surse</h1>
            <p>Tot ce e juridic în HubStage vine de aici: acte oficiale sincronizate cu Portal Legislativ și reguli verificate automat pe citatul exact.{" "}AI: {providerLabel()}{provider() === "bridge" ? (workersOnline().length ? ` · worker activ: ${workersOnline().join(", ")}` : " · niciun worker conectat (npm run ai:bridge pe laptop)") : ""}.</p>
          </div>
        </div>
        <div className="kpis" style={{ gridTemplateColumns: "repeat(4,1fr)" }}>
          <div className="kpi"><span>Acte normative</span><b>{sources.length}</b><em>{synced === sources.length ? "toate sincronizate" : `${sources.length - synced} nesincronizate: rulează legal:sync`}</em></div>
          <div className={`kpi${pendingAmend ? " hot" : ""}`}><span>Modificări încă neconsolidate</span><b>{pendingAmend}</b><em className={pendingAmend ? "dn" : undefined}>{pendingAmend ? "regulile atinse stau în afara calculelor" : cycle ? "verificat automat la fiecare ciclu" : "se verifică la primul ciclu"}</em></div>
          <div className="kpi"><span>Reguli verificate</span><b>{counts.verificat ?? 0}<small>/{rules.length}</small></b><em>{counts.propus ?? 0} propuse de AI</em></div>
          <div className={`kpi${rules.length - (counts.verificat ?? 0) ? " hot" : ""}`}><span>De verificat</span><b>{rules.length - (counts.verificat ?? 0)}</b><em className={rules.length - (counts.verificat ?? 0) ? "dn" : undefined}>{counts.de_reverificat ? `${counts.de_reverificat} de reverificat după o modificare` : "fără ele, calculele arată goluri"}</em></div>
        </div>

        {eroare ? <div className="panel" style={{ borderColor: "var(--bad)", marginBottom: 16 }}><span className="tag bad">verificare refuzată</span> {eroare}</div> : null}

        <CyclePanel runAction={runCycleAction} back={base} />
        <CoveragePanel />

        <AskBox />

        <div className="panel">
          <div className="ph2"><h3>Acte normative</h3></div>
          <div className="scroll">
            <table className="dt">
              <thead><tr><th className="l">Act</th><th className="l">Versiune curentă</th><th className="l">Ultima verificare</th><th></th></tr></thead>
              <tbody>
                {sources.map((s) => (
                  <tr key={s.id}>
                    <td className="l" style={{ whiteSpace: "normal", maxWidth: 480 }}>
                      {s.official_url ? <a href={s.official_url} target="_blank" rel="noreferrer">{s.title}</a> : s.title}
                      <div className="sub2">{s.id} · {s.adapter}</div>
                    </td>
                    <td className="l">{s.version_id ? `v${s.version_id}, adusă ${s.fetched_at}` : <span className="gap">nesincronizată</span>}{s.in_force_from ? <div className="sub2">forma consolidată din {s.in_force_from}</div> : null}
                      {(() => { const a = cycle?.amendments.find((x) => x.source === s.id); return a ? <div className="gap">{a.detail}</div> : s.version_id && isStale(s.in_force_from) && cycle ? <div className="sub2">Consolidare veche, dar verificată automat: niciun act modificator în vigoare după ea.</div> : null; })()}</td>
                    <td className="l" style={{ whiteSpace: "normal", maxWidth: 360 }}>
                      {s.last_outcome ? <><span className={`tag ${s.last_outcome === "eroare" ? "bad" : "ok"}`}>{s.last_outcome}</span> <span className="sub2">{s.last_at}</span>{s.last_detail ? <div className="sub2">{s.last_detail}</div> : null}</> : "—"}
                    </td>
                    <td><form action={syncAction}><input type="hidden" name="back" value={base} /><input type="hidden" name="id" value={s.id} /><button className="btn ghost">Sincronizează</button></form></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <div className="panel">
          <div className="ph2">
            <h3>Reguli</h3>
            <div className="r">
              <div className="seg">
                <Link href="?" className={filter === "toate" ? "on" : undefined}>Toate {rules.length}</Link>
                <Link href="?f=deverificat" className={filter === "deverificat" ? "on" : undefined}>De verificat {rules.length - (counts.verificat ?? 0)}</Link>
                <Link href="?f=verificate" className={filter === "verificate" ? "on" : undefined}>Verificate {counts.verificat ?? 0}</Link>
              </div>
              <form action={autoVerifyAllAction}><input type="hidden" name="back" value={base} /><button className="btn" disabled={!aiAvailable()}>Verifică automat</button></form>
            </div>
          </div>
          <div className="rules">
            {shown.map((r) => (
              <details key={r.id} id={r.id} className="rule">
                <summary>
                  <div><b>{r.label}</b><span className="sub2">{r.id} · {r.source_id}{r.source_ref ? `, ${r.source_ref}` : ""}</span></div>
                  <code>{r.value ?? "—"}</code>
                  <span className={`tag ${STATUS[r.status]}`}>{r.status.replace("_", " ")}</span>
                </summary>
                <div className="body">
                  {r.quote ? <div className="quote">„{r.quote}”{r.verified_by ? <div className="sub2">{r.verified_by === "verificare automată" ? "verificată automat" : `verificat de ${r.verified_by}`}, {r.verified_at}</div> : null}</div> : null}
                  {r.status === "verificat" && r.verified_by === "verificare automată" ? <p className="sub">Verificată automat: citat literal, cifrele scrise în citat, doi cititori independenți de acord, sursă la zi.</p> : null}
                  {r.status !== "verificat" && json<{ motiv?: string }>(r.verification, {}).motiv ? <p className="sub"><b>În coadă:</b> {json<{ motiv?: string }>(r.verification, {}).motiv}</p> : r.note && r.status !== "verificat" ? <p className="sub">{r.note}</p> : null}
                  {r.status !== "verificat" ? (
                    <div className="grid2">
                      <form action={proposeAction} className="ai"><input type="hidden" name="back" value={base} />
                        <input type="hidden" name="id" value={r.id} />
                        <p className="sub">AI-ul caută în textul oficial citatul care susține regula. Tu îl confirmi.</p>
                        <button className="btn ghost" disabled={!aiAvailable()}>Caută citatul cu AI</button>
                      </form>
                      <form action={verifyAction} className="vf"><input type="hidden" name="back" value={base} />
                        <input type="hidden" name="id" value={r.id} />
                        <textarea name="quote" rows={3} defaultValue={r.quote ?? ""} placeholder="Citatul exact din textul oficial" />
                        <div className="row">
                          <input type="text" name="ref" defaultValue={r.source_ref ?? ""} placeholder="art. / alin." />
                          <input type="text" name="value" defaultValue={r.value ?? ""} placeholder="valoare JSON" />
                        </div>
                        <button className="btn">Confirm pe citat</button>
                      </form>
                    </div>
                  ) : null}
                </div>
              </details>
            ))}
          </div>
        </div>
      </div>
    </>
  );
}
