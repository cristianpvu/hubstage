import { Header } from "@/components/Header";
import { Provenance, Gap } from "@/components/Provenance";
import { currentUser } from "@/server/session";
import { requireEvent, pill } from "@/server/events";
import { computeDeclarations } from "@/server/calc/declaratii";
import { deadlineFor } from "@/server/calc/termene";
import { planFilings } from "@/server/filings/plan";
import { dateRo, lei, lei2, money } from "@/components/format";
import { unit } from "@/money";
import { t } from "@/i18n";
import Link from "next/link";

export const dynamic = "force-dynamic";

// Ce primesc artiștii din eveniment: remunerațiile datorate prin organismele de gestiune colectivă, calculate din
// vânzările de pe toate platformele, cu termenul și starea raportului. Aceleași cifre ca în Declarații și Depuneri.
const WHO = (): { id: string; titlu: string; cine: string }[] => [
  { id: "ucmr-ada", titlu: t("Compozitori și textieri", "Composers and lyricists"), cine: t("prin UCMR-ADA, pentru muzica cântată", "via UCMR-ADA, for the music performed") },
  { id: "credidam", titlu: t("Artiști interpreți", "Performers"), cine: t("prin CREDIDAM, pentru interpretările de pe înregistrări", "via CREDIDAM, for recorded performances") },
  { id: "upfr", titlu: t("Producători de muzică", "Record producers"), cine: t("prin UPFR, pentru fonogramele folosite", "via UPFR, for the recordings used") },
];

const STATUS = (): Record<string, { label: string; tag: string }> => ({
  lipsa_date: { label: t("se pregătește", "being prepared"), tag: "warn" }, pregatit: { label: t("gata de aprobat", "ready to approve"), tag: "ok" }, aprobat: { label: t("aprobat", "approved"), tag: "ok" },
  trimis: { label: t("trimis", "sent"), tag: "ok" }, confirmat: { label: t("încheiat", "done"), tag: "ok" }, eroare: { label: t("eroare", "error"), tag: "bad" },
});

export default async function Artisti({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const event = await requireEvent(id);
  const user = await currentUser();
  const rep = computeDeclarations(id);
  const filings = await planFilings(id, user?.id);
  const status = STATUS();
  const rows = WHO().map((w) => {
    const line = rep.lines.find((l) => l.id === w.id);
    const filing = filings.find((f) => f.obligation === `${w.id}.raport`);
    return { ...w, line, filing, due: line ? deadlineFor(w.id, event) : null };
  }).filter((r) => r.line && !(r.line.ok && r.line.na));
  const total = rows.reduce((a, r) => a + (r.line?.ok ? r.line.amount : 0), 0);
  const pending = rows.filter((r) => !r.line?.ok).length;
  const perTicket = rep.totals.tickets ? total / rep.totals.tickets : 0;

  return (
    <>
      <Header event={pill(event)} active="artisti" />
      <div className="wrap pg-art">
        <div className="ph">
          <div>
            <h1>{t("Artiști", "Artists")}</h1>
            <p>{t(`Cât primesc creatorii muzicii din ${event.name}, din vânzările de pe toate platformele, și când ajung banii la ei.`, `What the music's creators get from ${event.name}, from sales on every platform, and when the money reaches them.`)}</p>
          </div>
        </div>

        <div className="kpis k4">
          <div className="kpi"><span>{pending ? t("Ajung la artiști, din ce se poate calcula", "Goes to artists, from what can be calculated") : t("Ajung la artiști", "Goes to artists")}</span><b style={{ color: "var(--pink)" }}>{lei(Math.round(total))}<small>{unit("RON")}</small></b><em>{t("prin organismele de gestiune colectivă", "through collective rights societies")}</em></div>
          <div className="kpi"><span>{t("Din fiecare bilet", "From each ticket")}</span><b>{lei2(perTicket)}<small>{unit("RON")}</small></b><em>{t(`în medie, din ${lei(rep.totals.tickets)} bilete vândute`, `on average, from ${lei(rep.totals.tickets)} tickets sold`)}</em></div>
          <div className="kpi"><span>{t("Organisme care primesc", "Societies receiving")}</span><b>{rows.length}</b><em>{rows.map((r) => r.id.toUpperCase()).join(", ") || "—"}</em></div>
          <div className="kpi"><span>{t("Rapoarte trimise", "Reports sent")}</span><b>{rows.filter((r) => ["trimis", "confirmat"].includes(r.filing?.status ?? "")).length}<small>/ {rows.length}</small></b><em><Link href={`/evenimente/${id}/depuneri`}>{t("pregătite în Depuneri", "prepared in Filings")}</Link></em></div>
        </div>

        <div className="stack" style={{ gap: 14 }}>
          {rows.map((r) => {
            const l = r.line!;
            const st = r.filing ? status[r.filing.status] ?? { label: r.filing.status, tag: "warn" } : null;
            return (
              <div key={r.id} className="panel">
                <div className="ph2">
                  <h3>{r.titlu} <span style={{ color: "var(--m)", fontWeight: 400 }}>· {r.cine}</span></h3>
                  <div className="r">{st ? <span className={`tag ${st.tag}`}>{t("raport", "report")}: {st.label}</span> : null}</div>
                </div>
                <div style={{ display: "grid", gridTemplateColumns: "220px 1fr", gap: 18, alignItems: "start", marginTop: 8 }}>
                  <div>
                    <div className="big" style={{ fontSize: 40, display: "flex", alignItems: "baseline", whiteSpace: "nowrap" }}>{l.ok ? lei(Math.round(l.amount)) : "—"}{l.ok ? <small style={{ fontSize: 15, color: "var(--m)", marginLeft: 6 }}>{unit("RON")}</small> : null}</div>
                    <p className="sub" style={{ marginTop: 8 }}>
                      {r.due?.ok ? `${t("termen", "due")} ${dateRo(r.due.date)}` : t("termen în pregătire", "deadline being prepared")}
                      {r.filing?.recipient ? <><br />{t("către", "to")} {r.filing.recipient}</> : null}
                    </p>
                  </div>
                  <div>
                    {l.ok ? (
                      <>
                        <p className="sub" style={{ marginBottom: 6 }}>{l.formula}</p>
                        {rep.platforms.length > 1 ? (
                          <p className="sub" style={{ marginBottom: 6 }}>
                            {rep.platforms.map((p) => `${p.name} ${money(l.byPlatform[p.platformId] ?? 0)}`).join(" · ")}
                          </p>
                        ) : null}
                        <Provenance from={l.from} />
                      </>
                    ) : <Gap text={l.gap} />}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
        <p className="note" style={{ marginTop: 14 }}>
          {t("Sumele vin din aceleași vânzări confirmate ca la Declarații; rapoartele de calcul se pregătesc în Depuneri, cu termenul legal.", "Amounts come from the same confirmed sales as Taxes; calculation reports are prepared in Filings, with the legal deadline.")}
        </p>
      </div>
    </>
  );
}
