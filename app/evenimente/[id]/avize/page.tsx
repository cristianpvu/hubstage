import Link from "next/link";
import "../../../styles/pages/avize.css";
import { Header } from "@/components/Header";
import { Provenance, Gap } from "@/components/Provenance";
import { currentUser, isAdmin } from "@/server/session";
import { requireEvent, pill } from "@/server/events";
import { permitsFor } from "@/server/permits";
import { t } from "@/i18n";

export const dynamic = "force-dynamic";

const kindName = (k: string) => ({
  concert: t("concert", "a concert"), festival: t("festival", "a festival"), teatru: t("spectacol de teatru", "a theatre show"), film: t("proiecție", "a screening"),
  conferinta: t("conferință", "a conference"), sport: t("eveniment sportiv", "a sports event"),
} as Record<string, string>)[k] ?? k;

const STATUS = (s: string) => s === "obligatoriu" ? { tag: "warn", label: t("obligatoriu", "required") }
  : s === "nu_e_necesar" ? { tag: "ok", label: t("nu e necesar", "not needed") } : { tag: "", label: t("în pregătire", "being prepared") };

export default async function Avize({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const event = await requireEvent(id);
  const admin = isAdmin(await currentUser());
  const items = permitsFor(event);
  const required = items.filter((i) => i.status === "obligatoriu");
  const notNeeded = items.filter((i) => i.status === "nu_e_necesar").length;
  const pending = items.length - required.length - notNeeded;
  const docs = required.reduce((a, p) => a + p.documents.length, 0);
  const name = (pid: string) => items.find((p) => p.id === pid)?.name ?? pid;

  return (
    <>
      <Header event={pill(event)} active="avize" />
      <div className="wrap pg-avize">
        <div className="ph">
          <div>
            <h1>{t("Avize", "Permits")}</h1>
            <p>{t(
              `Aprobările de care poate avea nevoie un ${kindName(event.kind)}${event.outdoor ? " în aer liber" : ""}, în ordinea în care se obțin.`,
              `The approvals ${kindName(event.kind)}${event.outdoor ? " held outdoors" : ""} may need, in the order you get them.`,
            )}</p>
          </div>
          {admin ? <Link className="btn ghost" href={`/evenimente/${event.id}/surse`}>{t("Editează regulile", "Edit the rules")}</Link> : null}
        </div>

        <div className="kpis k3">
          <div className={`kpi${required.length ? " warn" : ""}`}><span>{t("Obligatorii", "Required")}</span><b>{required.length}</b><em>{required.length ? t(`${docs} documente de pregătit`, `${docs} documents to prepare`) : t("niciunul confirmat încă", "none confirmed yet")}</em></div>
          <div className="kpi"><span>{t("Nu sunt necesare", "Not needed")}</span><b>{notNeeded}</b><em>{t("pentru acest tip de eveniment", "for this kind of event")}</em></div>
          <div className="kpi"><span>{t("În pregătire", "Being prepared")}</span><b>{pending}</b><em>{pending ? t("le completăm noi din textul oficial", "we're completing them from the official text") : t("toate verificate", "all verified")}</em></div>
        </div>

        <section className="panel">
          <div className="ph2"><h3>{t("Pașii, în ordine", "Steps, in order")}</h3></div>
          <ol className="steps">
            {items.map((p, i) => {
              const st = STATUS(p.status);
              return (
                <li key={p.id} className={p.status === "nu_e_necesar" ? "off" : undefined}>
                  <span className="n">{i + 1}</span>
                  <div className="body">
                    <div className="top">
                      <div>
                        <h4>{p.name}</h4>
                        <p>{p.authority}{p.dependsOn.length ? t(` · după ${p.dependsOn.map(name).join(", ")}`, ` · after ${p.dependsOn.map(name).join(", ")}`) : ""}</p>
                      </div>
                      <span className={`tag ${st.tag}`}>{st.label}</span>
                    </div>
                    {p.documents.length && p.status !== "nu_e_necesar" ? (
                      <ul className="docs">{p.documents.map((d) => <li key={d.nume}>{d.nume}</li>)}</ul>
                    ) : null}
                    <details className="why">
                      <summary>{t("Temeiul legal", "Legal basis")}</summary>
                      {p.rule.ok ? <Provenance from={p.rule.from} /> : <Gap text={p.rule.gap} />}
                    </details>
                  </div>
                </li>
              );
            })}
          </ol>
        </section>
      </div>
    </>
  );
}
