import { Header } from "@/components/Header";
import { getDb } from "@/server/db";
import { listRules } from "@/server/legal/rules";
import { hasKey } from "@/server/ai";
import { AskBox } from "./AskBox";
import { verifyAction, proposeAction, syncAction } from "./actions";

export const dynamic = "force-dynamic";

type SourceView = { id: string; title: string; adapter: string; official_url: string | null; version_id: number | null; fetched_at: string | null; in_force_from: string | null; last_outcome: string | null; last_detail: string | null; last_at: string | null };

// Portalul nu consolidează imediat fiecare modificare. O sursă neconsolidată de peste un an primește avertisment.
function isStale(consolidatedOn: string | null): boolean {
  if (!consolidatedOn) return true;
  return Date.now() - new Date(consolidatedOn).getTime() > 365 * 24 * 3600 * 1000;
}

const STATUS: Record<string, string> = { verificat: "ok", propus: "warn", neverificat: "warn", de_reverificat: "bad" };

export default async function Surse({ searchParams }: { searchParams: Promise<{ eroare?: string }> }) {
  const { eroare } = await searchParams;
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

  return (
    <>
      <Header active="surse" />
      <div className="wrap stack">
        <div className="ph">
          <div>
            <h1>Surse</h1>
            <p>
              Tot ce e juridic în HubStage vine de aici: {sources.length} acte oficiale sincronizate cu Portal Legislativ și {rules.length} reguli
              ({counts.verificat ?? 0} verificate, {counts.propus ?? 0} propuse, {counts.neverificat ?? 0} neverificate, {counts.de_reverificat ?? 0} de reverificat).
              {hasKey() ? "" : " Lipsește ANTHROPIC_API_KEY: întrebările și propunerile AI sunt oprite."}
            </p>
          </div>
        </div>

        {eroare ? <div className="panel" style={{ borderColor: "var(--bad)" }}><span className="tag bad">verificare refuzată</span> {eroare}</div> : null}

        <AskBox />

        <div className="panel" style={{ padding: 0 }}>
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
                      {isStale(s.in_force_from) ? <div className="gap">Ultima consolidare pe Portal e din {s.in_force_from}: modificările de după pot lipsi. Verifică actele modificatoare înainte de a confirma reguli pe această sursă.</div> : null}</td>
                    <td className="l" style={{ whiteSpace: "normal", maxWidth: 360 }}>
                      {s.last_outcome ? <><span className={`tag ${s.last_outcome === "eroare" ? "bad" : "ok"}`}>{s.last_outcome}</span> <span className="sub2">{s.last_at}</span>{s.last_detail ? <div className="sub2">{s.last_detail}</div> : null}</> : "—"}
                    </td>
                    <td><form action={syncAction}><input type="hidden" name="id" value={s.id} /><button className="btn ghost">Sincronizează</button></form></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <div className="panel" style={{ padding: 0 }}>
          <div className="ph2"><h3>Reguli</h3></div>
          <div className="stack" style={{ padding: 22 }}>
            {rules.map((r) => (
              <div key={r.id} id={r.id} className="panel" style={{ background: "var(--s2)" }}>
                <div style={{ display: "flex", justifyContent: "space-between", gap: 12 }}>
                  <div>
                    <b>{r.label}</b> <span className="sub2">{r.id} · {r.source_id}{r.source_ref ? `, ${r.source_ref}` : ""}</span>
                    <div className="sub">valoare: <code>{r.value ?? "—"}</code></div>
                  </div>
                  <span className={`tag ${STATUS[r.status]}`}>{r.status.replace("_", " ")}</span>
                </div>
                {r.quote ? <div className="quote" style={{ marginTop: 10 }}>„{r.quote}”{r.verified_by ? <div className="sub2">verificat de {r.verified_by}, {r.verified_at}</div> : null}</div> : null}
                {r.note && r.status !== "verificat" ? <p className="sub" style={{ marginTop: 8 }}>{r.note}</p> : null}
                {r.status !== "verificat" ? (
                  <div className="grid2" style={{ marginTop: 12 }}>
                    <form action={proposeAction}>
                      <input type="hidden" name="id" value={r.id} />
                      <button className="btn ghost" disabled={!hasKey()}>Caută citatul cu AI</button>
                    </form>
                    <form action={verifyAction} className="stack">
                      <input type="hidden" name="id" value={r.id} />
                      <textarea name="quote" rows={3} defaultValue={r.quote ?? ""} placeholder="Citatul exact din textul oficial" />
                      <div style={{ display: "flex", gap: 8 }}>
                        <input type="text" name="ref" defaultValue={r.source_ref ?? ""} placeholder="art. / alin." />
                        <input type="text" name="value" defaultValue={r.value ?? ""} placeholder='valoare JSON' />
                        <input type="text" name="by" placeholder="Numele tău" required />
                      </div>
                      <button className="btn">Confirm pe citat</button>
                    </form>
                  </div>
                ) : null}
              </div>
            ))}
          </div>
        </div>
      </div>
    </>
  );
}
