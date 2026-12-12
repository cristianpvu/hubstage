import { lastCycle } from "@/server/legal/cycle";
import { recentChanges, type ChangeKind } from "@/server/legal/changes";
import { getDb } from "@/server/db";

// Starea sincronizării juridice și jurnalul schimbărilor: ce s-a verificat, când, ce s-a schimbat și ce efect are.
const KIND: Record<ChangeKind, { label: string; tag: string }> = {
  text_schimbat: { label: "lege modificată", tag: "warn" },
  modificare_neconsolidata: { label: "modificare publicată", tag: "warn" },
  sursa_noua: { label: "sursă nouă", tag: "ok" },
  regula_noua: { label: "regulă nouă", tag: "ok" },
  regula_verificata: { label: "regulă verificată", tag: "ok" },
  regula_scoasa: { label: "scoasă din calcule", tag: "bad" },
  sincronizare_suspecta: { label: "text suspect", tag: "bad" },
  eroare: { label: "eroare", tag: "bad" },
  gol_acoperire: { label: "gol de acoperire", tag: "bad" },
  gol_inchis: { label: "gol acoperit", tag: "ok" },
};

const ago = (iso: string) => {
  const m = Math.round((Date.now() - new Date(iso.endsWith("Z") || iso.includes("+") ? iso : `${iso.replace(" ", "T")}Z`).getTime()) / 60000);
  return m < 1 ? "acum" : m < 60 ? `acum ${m} min` : m < 48 * 60 ? `acum ${Math.round(m / 60)} h` : `acum ${Math.round(m / 1440)} zile`;
};

export function CyclePanel({ runAction, back }: { runAction: (f: FormData) => Promise<void>; back: string }) {
  const c = lastCycle();
  const changes = recentChanges(20);
  const discovered = getDb().prepare("SELECT status, COUNT(*) n FROM discovered_acts GROUP BY status").all() as { status: string; n: number }[];
  const d = Object.fromEntries(discovered.map((x) => [x.status, x.n]));
  const verified = c?.verification.filter((v) => v.status === "verificat").length ?? 0;
  return (
    <div className="panel" style={{ marginBottom: 16 }}>
      <div className="ph2">
        <h3>Sincronizarea cu legislația</h3>
        <div className="r">
          <form action={runAction}><input type="hidden" name="back" value={back} /><button className="btn">Sincronizează și verifică acum</button></form>
        </div>
      </div>
      <div style={{ padding: "4px 22px 18px" }}>
        {c ? (
          <p className="sub">
            Ultimul ciclu: <b style={{ color: "var(--t)" }}>{ago(c.finished || c.started)}</b>{" "}
            <span className={`tag ${c.ok ? "ok" : "bad"}`}>{c.ok ? "reușit" : "cu probleme"}</span>{" · "}
            {c.sync.length} surse verificate pe Portal Legislativ ({c.sync.filter((s) => s.outcome === "schimbat").length} schimbate)
            {" · "}{c.amendments.length ? `${c.amendments.length} cu modificări încă neconsolidate` : "nicio modificare neconsolidată"}
            {" · "}{"skipped" in c.discovery ? "descoperire: rulată azi" : `descoperire: ${c.discovery.evaluated} acte noi evaluate, ${c.discovery.registered.length} surse adăugate`}
            {" · "}{verified ? `${verified} reguli verificate` : "nimic nou de verificat"}
            {" · "}audit: {c.audit.removed.length ? <span className="gap">{c.audit.removed.length} reguli scoase</span> : `toate cele ${c.audit.checked} reguli verificate trec`}
            {c.error ? <span className="gap"> · {c.error}</span> : null}
          </p>
        ) : (
          <p className="sub">Ciclul juridic nu a rulat încă pe acest server. Rulează din oră în oră după instalarea timerului (deploy/install-legal-timer.sh).</p>
        )}
        <p className="sub" style={{ marginTop: 4 }}>
          Acte evaluate de descoperire: {d.inregistrat ?? 0} adăugate ca surse, {d.irelevant ?? 0} irelevante{d.eroare ? `, ${d.eroare} cu erori` : ""}.
          Ce se schimbă în lege ajunge singur aici; nicio regulă nu intră în calcule fără verificarea automată.
        </p>
        {changes.length ? (
          <div className="stack" style={{ marginTop: 14, gap: 8 }}>
            <h3 style={{ fontSize: 14 }}>Ce s-a schimbat</h3>
            {changes.map((ch) => (
              <div key={ch.id} style={{ display: "grid", gridTemplateColumns: "150px 1fr 90px", gap: 12, alignItems: "baseline", fontSize: 13 }}>
                <span className={`tag ${KIND[ch.kind]?.tag ?? "warn"}`}>{KIND[ch.kind]?.label ?? ch.kind}</span>
                <span>{ch.summary}</span>
                <span className="sub2" style={{ textAlign: "right" }}>{ago(ch.at)}</span>
              </div>
            ))}
          </div>
        ) : null}
      </div>
    </div>
  );
}
