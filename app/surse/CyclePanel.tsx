import { lastCycle } from "@/server/legal/cycle";
import { recentChanges, type ChangeKind } from "@/server/legal/changes";
import { getDb } from "@/server/db";
import { t } from "@/i18n";

// Starea sincronizării juridice și jurnalul schimbărilor: ce s-a verificat, când, ce s-a schimbat și ce efect are.
const KIND = (): Record<ChangeKind, { label: string; tag: string }> => ({
  text_schimbat: { label: t("lege modificată", "law amended"), tag: "warn" },
  modificare_neconsolidata: { label: t("modificare publicată", "amendment published"), tag: "warn" },
  sursa_noua: { label: t("sursă nouă", "new source"), tag: "ok" },
  regula_noua: { label: t("regulă nouă", "new rule"), tag: "ok" },
  regula_verificata: { label: t("regulă verificată", "rule verified"), tag: "ok" },
  regula_scoasa: { label: t("scoasă din calcule", "removed from calculations"), tag: "bad" },
  sincronizare_suspecta: { label: t("text suspect", "suspect text"), tag: "bad" },
  eroare: { label: t("eroare", "error"), tag: "bad" },
  gol_acoperire: { label: t("gol de acoperire", "coverage gap"), tag: "bad" },
  gol_inchis: { label: t("gol acoperit", "gap closed"), tag: "ok" },
});

const ago = (iso: string) => {
  const m = Math.round((Date.now() - new Date(iso.endsWith("Z") || iso.includes("+") ? iso : `${iso.replace(" ", "T")}Z`).getTime()) / 60000);
  return m < 1 ? t("acum", "just now") : m < 60 ? t(`acum ${m} min`, `${m} min ago`) : m < 48 * 60 ? t(`acum ${Math.round(m / 60)} h`, `${Math.round(m / 60)} h ago`) : t(`acum ${Math.round(m / 1440)} zile`, `${Math.round(m / 1440)} days ago`);
};

export function CyclePanel({ runAction, back }: { runAction: (f: FormData) => Promise<void>; back: string }) {
  const c = lastCycle();
  const kinds = KIND();
  const changes = recentChanges(20);
  const discovered = getDb().prepare("SELECT status, COUNT(*) n FROM discovered_acts GROUP BY status").all() as { status: string; n: number }[];
  const d = Object.fromEntries(discovered.map((x) => [x.status, x.n]));
  const verified = c?.verification.filter((v) => v.status === "verificat").length ?? 0;
  return (
    <div className="panel" style={{ marginBottom: 16 }}>
      <div className="ph2">
        <h3>{t("Sincronizarea cu legislația", "Legislation sync")}</h3>
        <div className="r">
          <form action={runAction}><input type="hidden" name="back" value={back} /><button className="btn">{t("Sincronizează și verifică acum", "Sync and verify now")}</button></form>
        </div>
      </div>
      <div style={{ padding: "4px 22px 18px" }}>
        {c ? (
          <p className="sub">
            {t("Ultimul ciclu:", "Last cycle:")} <b style={{ color: "var(--t)" }}>{ago(c.finished || c.started)}</b>{" "}
            <span className={`tag ${c.ok ? "ok" : "bad"}`}>{c.ok ? t("reușit", "succeeded") : t("cu probleme", "with problems")}</span>{" · "}
            {t(`${c.sync.length} surse verificate pe Portal Legislativ (${c.sync.filter((s) => s.outcome === "schimbat").length} schimbate)`, `${c.sync.length} sources checked on Portal Legislativ (${c.sync.filter((s) => s.outcome === "schimbat").length} changed)`)}
            {" · "}{c.amendments.length ? t(`${c.amendments.length} cu modificări încă neconsolidate`, `${c.amendments.length} with amendments not yet consolidated`) : t("nicio modificare neconsolidată", "no unconsolidated amendments")}
            {" · "}{"skipped" in c.discovery ? t("descoperire: rulată azi", "discovery: ran today") : t(`descoperire: ${c.discovery.evaluated} acte noi evaluate, ${c.discovery.registered.length} surse adăugate`, `discovery: ${c.discovery.evaluated} new acts evaluated, ${c.discovery.registered.length} sources added`)}
            {" · "}{verified ? t(`${verified} reguli verificate`, `${verified} rules verified`) : t("nimic nou de verificat", "nothing new to verify")}
            {" · "}audit: {c.audit.removed.length ? <span className="gap">{t(`${c.audit.removed.length} reguli scoase`, `${c.audit.removed.length} rules removed`)}</span> : t(`toate cele ${c.audit.checked} reguli verificate trec`, `all ${c.audit.checked} verified rules pass`)}
            {c.error ? <span className="gap"> · {c.error}</span> : null}
          </p>
        ) : (
          <p className="sub">{t("Ciclul juridic nu a rulat încă pe acest server. Rulează din oră în oră după instalarea timerului (deploy/install-legal-timer.sh).", "The legal cycle hasn't run on this server yet. It runs hourly once the timer is installed (deploy/install-legal-timer.sh).")}</p>
        )}
        <p className="sub" style={{ marginTop: 4 }}>
          {t(`Acte evaluate de descoperire: ${d.inregistrat ?? 0} adăugate ca surse, ${d.irelevant ?? 0} irelevante${d.eroare ? `, ${d.eroare} cu erori` : ""}. Ce se schimbă în lege ajunge singur aici; nicio regulă nu intră în calcule fără verificarea automată.`, `Acts evaluated by discovery: ${d.inregistrat ?? 0} added as sources, ${d.irelevant ?? 0} irrelevant${d.eroare ? `, ${d.eroare} with errors` : ""}. Changes in the law arrive here on their own; no rule enters calculations without automatic verification.`)}
        </p>
        {changes.length ? (
          <div className="stack" style={{ marginTop: 14, gap: 8 }}>
            <h3 style={{ fontSize: 14 }}>{t("Ce s-a schimbat", "What changed")}</h3>
            {changes.map((ch) => (
              <div key={ch.id} style={{ display: "grid", gridTemplateColumns: "150px 1fr 90px", gap: 12, alignItems: "baseline", fontSize: 13 }}>
                <span className={`tag ${kinds[ch.kind]?.tag ?? "warn"}`}>{kinds[ch.kind]?.label ?? ch.kind}</span>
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
