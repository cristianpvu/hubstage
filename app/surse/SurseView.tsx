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
import { t } from "@/i18n";
import { ruleLabel } from "@/i18n-data";

type SourceView = { id: string; title: string; adapter: string; official_url: string | null; version_id: number | null; fetched_at: string | null; in_force_from: string | null; last_outcome: string | null; last_detail: string | null; last_at: string | null };

// Portalul nu consolidează imediat fiecare modificare. O sursă neconsolidată de peste un an primește avertisment.
function isStale(consolidatedOn: string | null): boolean {
  if (!consolidatedOn) return true;
  return Date.now() - new Date(consolidatedOn).getTime() > 365 * 24 * 3600 * 1000;
}

const STATUS: Record<string, string> = { verificat: "ok", propus: "warn", neverificat: "warn", de_reverificat: "bad" };
const STATUS_TXT = (): Record<string, string> => ({ verificat: t("verificat", "verified"), propus: t("propus", "proposed"), neverificat: t("neverificat", "unverified"), de_reverificat: t("de reverificat", "to re-verify") });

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
            <h1>{t("Surse", "Sources")}</h1>
            <p>{t("Tot ce e juridic în HubStage vine de aici: acte oficiale sincronizate cu Portal Legislativ și reguli verificate automat pe citatul exact.", "Everything legal in HubStage comes from here: official acts synced with Portal Legislativ and rules verified automatically against the exact quote.")}{" "}AI: {providerLabel()}{provider() === "bridge" ? (workersOnline().length ? ` · ${t("worker activ", "active worker")}: ${workersOnline().join(", ")}` : t(" · niciun worker conectat (npm run ai:bridge pe laptop)", " · no worker connected (npm run ai:bridge on the laptop)")) : ""}.</p>
          </div>
        </div>
        <div className="kpis k4">
          <div className="kpi"><span>{t("Acte normative", "Legal acts")}</span><b>{sources.length}</b><em>{synced === sources.length ? t("toate sincronizate", "all synced") : t(`${sources.length - synced} nesincronizate: rulează legal:sync`, `${sources.length - synced} not synced: run legal:sync`)}</em></div>
          <div className={`kpi${pendingAmend ? " hot" : ""}`}><span>{t("Modificări încă neconsolidate", "Amendments not yet consolidated")}</span><b>{pendingAmend}</b><em className={pendingAmend ? "dn" : undefined}>{pendingAmend ? t("regulile atinse stau în afara calculelor", "affected rules are kept out of calculations") : cycle ? t("verificat automat la fiecare ciclu", "checked automatically every cycle") : t("se verifică la primul ciclu", "checked on the first cycle")}</em></div>
          <div className="kpi"><span>{t("Reguli verificate", "Verified rules")}</span><b>{counts.verificat ?? 0}<small>/{rules.length}</small></b><em>{t(`${counts.propus ?? 0} propuse de AI`, `${counts.propus ?? 0} proposed by AI`)}</em></div>
          <div className={`kpi${rules.length - (counts.verificat ?? 0) ? " hot" : ""}`}><span>{t("De verificat", "To verify")}</span><b>{rules.length - (counts.verificat ?? 0)}</b><em className={rules.length - (counts.verificat ?? 0) ? "dn" : undefined}>{counts.de_reverificat ? t(`${counts.de_reverificat} de reverificat după o modificare`, `${counts.de_reverificat} to re-verify after an amendment`) : t("fără ele, calculele arată goluri", "without them, calculations show gaps")}</em></div>
        </div>

        {eroare ? <div className="panel" style={{ borderColor: "var(--bad)", marginBottom: 16 }}><span className="tag bad">{t("verificare refuzată", "verification refused")}</span> {eroare}</div> : null}

        <CyclePanel runAction={runCycleAction} back={base} />
        <CoveragePanel />

        <AskBox />

        <div className="panel">
          <div className="ph2"><h3>{t("Acte normative", "Legal acts")}</h3></div>
          <div className="scroll">
            <table className="dt">
              <thead><tr><th className="l">{t("Act", "Act")}</th><th className="l">{t("Versiune curentă", "Current version")}</th><th className="l">{t("Ultima verificare", "Last check")}</th><th></th></tr></thead>
              <tbody>
                {sources.map((s) => (
                  <tr key={s.id}>
                    <td className="l" style={{ whiteSpace: "normal", maxWidth: 480 }}>
                      {s.official_url ? <a href={s.official_url} target="_blank" rel="noreferrer">{s.title}</a> : s.title}
                      <div className="sub2">{s.id} · {s.adapter}</div>
                    </td>
                    <td className="l">{s.version_id ? t(`v${s.version_id}, adusă ${s.fetched_at}`, `v${s.version_id}, fetched ${s.fetched_at}`) : <span className="gap">{t("nesincronizată", "not synced")}</span>}{s.in_force_from ? <div className="sub2">{t("forma consolidată din", "consolidated as of")} {s.in_force_from}</div> : null}
                      {(() => { const a = cycle?.amendments.find((x) => x.source === s.id); return a ? <div className="gap">{a.detail}</div> : s.version_id && isStale(s.in_force_from) && cycle ? <div className="sub2">{t("Consolidare veche, dar verificată automat: niciun act modificator în vigoare după ea.", "Old consolidation, but checked automatically: no amending act in force after it.")}</div> : null; })()}</td>
                    <td className="l" style={{ whiteSpace: "normal", maxWidth: 360 }}>
                      {s.last_outcome ? <><span className={`tag ${s.last_outcome === "eroare" ? "bad" : "ok"}`}>{({ eroare: t("eroare", "error"), neschimbat: t("neschimbat", "unchanged"), suspect: t("suspect", "suspect"), schimbat: t("schimbat", "changed") } as Record<string, string>)[s.last_outcome] ?? s.last_outcome}</span> <span className="sub2">{s.last_at}</span>{s.last_detail ? <div className="sub2">{s.last_detail}</div> : null}</> : "—"}
                    </td>
                    <td><form action={syncAction}><input type="hidden" name="back" value={base} /><input type="hidden" name="id" value={s.id} /><button className="btn ghost">{t("Sincronizează", "Sync")}</button></form></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <div className="panel">
          <div className="ph2">
            <h3>{t("Reguli", "Rules")}</h3>
            <div className="r">
              <div className="seg">
                <Link href="?" className={filter === "toate" ? "on" : undefined}>{t("Toate", "All")} {rules.length}</Link>
                <Link href="?f=deverificat" className={filter === "deverificat" ? "on" : undefined}>{t("De verificat", "To verify")} {rules.length - (counts.verificat ?? 0)}</Link>
                <Link href="?f=verificate" className={filter === "verificate" ? "on" : undefined}>{t("Verificate", "Verified")} {counts.verificat ?? 0}</Link>
              </div>
              <form action={autoVerifyAllAction}><input type="hidden" name="back" value={base} /><button className="btn" disabled={!aiAvailable()}>{t("Verifică automat", "Verify automatically")}</button></form>
            </div>
          </div>
          <div className="rules">
            {shown.map((r) => (
              <details key={r.id} id={r.id} className="rule">
                <summary>
                  <div><b>{ruleLabel(r.id, r.label)}</b><span className="sub2">{r.id} · {r.source_id}{r.source_ref ? `, ${r.source_ref}` : ""}</span></div>
                  <code>{r.value ?? "—"}</code>
                  <span className={`tag ${STATUS[r.status]}`}>{STATUS_TXT()[r.status] ?? r.status.replace("_", " ")}</span>
                </summary>
                <div className="body">
                  {r.quote ? <div className="quote">„{r.quote}”{r.verified_by ? <div className="sub2">{r.verified_by === "verificare automată" ? t("verificată automat", "verified automatically") : t(`verificat de ${r.verified_by}`, `verified by ${r.verified_by}`)}, {r.verified_at}</div> : null}</div> : null}
                  {r.status === "verificat" && r.verified_by === "verificare automată" ? <p className="sub">{t("Verificată automat: citat literal, cifrele scrise în citat, doi cititori independenți de acord, sursă la zi.", "Verified automatically: literal quote, figures written in the quote, two independent readers agree, source up to date.")}</p> : null}
                  {r.status !== "verificat" && json<{ motiv?: string }>(r.verification, {}).motiv ? <p className="sub"><b>{t("În coadă:", "Queued:")}</b> {json<{ motiv?: string }>(r.verification, {}).motiv}</p> : r.note && r.status !== "verificat" ? <p className="sub">{r.note}</p> : null}
                  {r.status !== "verificat" ? (
                    <div className="grid2">
                      <form action={proposeAction} className="ai"><input type="hidden" name="back" value={base} />
                        <input type="hidden" name="id" value={r.id} />
                        <p className="sub">{t("AI-ul caută în textul oficial citatul care susține regula. Tu îl confirmi.", "AI looks in the official text for the quote that supports the rule. You confirm it.")}</p>
                        <button className="btn ghost" disabled={!aiAvailable()}>{t("Caută citatul cu AI", "Find the quote with AI")}</button>
                      </form>
                      <form action={verifyAction} className="vf"><input type="hidden" name="back" value={base} />
                        <input type="hidden" name="id" value={r.id} />
                        <textarea name="quote" rows={3} defaultValue={r.quote ?? ""} placeholder={t("Citatul exact din textul oficial", "The exact quote from the official text")} />
                        <div className="row">
                          <input type="text" name="ref" defaultValue={r.source_ref ?? ""} placeholder="art. / alin." />
                          <input type="text" name="value" defaultValue={r.value ?? ""} placeholder={t("valoare JSON", "JSON value")} />
                        </div>
                        <button className="btn">{t("Confirm pe citat", "Confirm on quote")}</button>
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
