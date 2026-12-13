import Link from "next/link";
import { Fragment } from "react";
import "../../../styles/pages/rapoarte.css";
import { Header } from "@/components/Header";
import { Pager } from "@/components/Pager";
import { requireEvent, pill } from "@/server/events";
import { decont } from "@/server/calc/decont";
import { allPlatforms, extractionOf, fieldText, noteText, reports, reportState, type ReportRow, type ReportState } from "@/server/calc/sales";
import { dayMonth, lei, money, num1 } from "@/components/format";
import { today } from "@/server/legal/rules";
import { AddReport } from "./AddReport";
import { ReportSearch } from "./ReportSearch";
import { confirmReport, reextractReport, rejectReport, uploadReports } from "./actions";
import { plural, t } from "@/i18n";

export const dynamic = "force-dynamic";

const TY: Record<string, string> = { link: "LINK", pdf: "PDF", xls: "XLS", captura: "PNG", manual: "MAN" };
const PAGE = 12;
const FILTERS = ["toate", "adaugate", "rezolvat", "diferente"] as const;
type Filter = (typeof FILTERS)[number];
const filterLabel = (f: Filter) => ({ toate: t("Toate", "All"), adaugate: t("Adăugate", "Added"), rezolvat: t("De rezolvat", "Needs you"), diferente: t("Cu diferențe", "With differences") })[f];
type Item = { r: ReportRow; s: ReportState };

const norm = (s: string) => s.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();

export default async function Rapoarte({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ f?: string; pl?: string; q?: string; p?: string }> }) {
  const { id } = await params;
  const sp = await searchParams;
  const event = await requireEvent(id);
  const platforms = allPlatforms();
  const pname = (pid: string) => platforms.find((p) => p.id === pid)?.name ?? pid;
  const pcolor = (pid: string) => platforms.find((p) => p.id === pid)?.color ?? event.accent;

  // Pierderea din comision, în moneda viramentului (un raport are un singur virament).
  const lost = new Map<number, number>();
  const lostCur = new Map<number, string>();
  for (const p of decont(event).payouts) if (p.reportId && (p.diff ?? 0) < -0.5) { lost.set(p.reportId, (lost.get(p.reportId) ?? 0) + (p.diff ?? 0)); lostCur.set(p.reportId, p.currency); }

  const all: Item[] = reports({ eventId: id }).map((r) => ({ r, s: reportState(r) })).filter((x) => x.s !== "respins");
  const matches: Record<Filter, (x: Item) => boolean> = {
    toate: () => true,
    adaugate: (x) => x.s === "adaugat",
    rezolvat: (x) => x.s === "intrebare" || x.s === "problema" || x.s === "citire",
    diferente: (x) => lost.has(x.r.id),
  };
  const f: Filter = FILTERS.some((k) => k === sp.f) ? (sp.f as Filter) : "toate";
  const plat = platforms.some((p) => p.id === sp.pl) ? sp.pl : undefined;
  const q = norm((sp.q ?? "").trim());
  const used = platforms.filter((p) => all.some((x) => x.r.platform_id === p.id));

  const filtered = all.filter((x) => matches[f](x) && (!plat || x.r.platform_id === plat) && (!q || norm(`${x.r.file_path ?? ""} ${pname(x.r.platform_id)}`).includes(q)));
  const pages = Math.max(1, Math.ceil(filtered.length / PAGE));
  const page = Math.min(pages, Math.max(1, Number(sp.p) || 1));
  const shown = filtered.slice((page - 1) * PAGE, page * PAGE);

  const lnk = (o: Record<string, string | number | undefined>) => {
    const u = new URLSearchParams();
    for (const [k, v] of Object.entries({ f: f === "toate" ? undefined : f, pl: plat, q: sp.q, ...o })) if (v !== undefined && v !== "") u.set(k, String(v));
    return `?${u}`;
  };

  const now = today();
  const yesterday = new Date(Date.parse(now) - 86400000).toISOString().slice(0, 10);
  const dayLabel = (iso: string) => (iso.slice(0, 10) === now ? t("Azi", "Today") : iso.slice(0, 10) === yesterday ? t("Ieri", "Yesterday") : `${dayMonth(iso)}${iso.slice(0, 4) !== now.slice(0, 4) ? ` ${iso.slice(0, 4)}` : ""}`);
  const groups: { label: string; items: Item[] }[] = [];
  for (const x of shown) {
    const label = x.s === "citire" ? t("Acum", "Now") : dayLabel(x.r.received_at);
    const g = groups.at(-1);
    if (g?.label === label) g.items.push(x); else groups.push({ label, items: [x] });
  }

  const title = (r: ReportRow) => (r.source_kind === "link" ? `${pname(r.platform_id)} · ${t("link public", "public link")}` : r.file_path ?? `${t("raport", "report")} #${r.id}`);
  const time = (r: ReportRow) => r.received_at.slice(11, 16);

  const row = ({ r, s }: Item) => {
    const ex = extractionOf(r) as ReturnType<typeof extractionOf> & { cumulative?: boolean; reads?: number; pending?: boolean };
    const ty = <span className="ty" style={{ background: pcolor(r.platform_id) }}>{TY[r.source_kind] ?? "DOC"}</span>;

    if (s === "citire") {
      const second = /a doua/.test(ex.note ?? "");
      return (
        <article className="it live">
          {ty}
          <div className="t"><b>{title(r)}</b><div>{second ? t("Prima citire nu s-a adunat. O citim încă o dată, cu atenție la fiecare cifră.", "The first read didn't add up. We're reading it again, checking every figure.") : t("Citim raportul și îl verificăm.", "Reading and checking the report.")}</div></div>
          <div className="steps">
            <span className="on">{t("Citit", "Read")}</span><i className={second ? "on" : "run"} />
            <span className={second ? "on" : undefined}>{t("Verificat", "Checked")}</span><i className={second ? "run" : undefined} />
            <span>{t("Adăugat", "Added")}</span>
          </div>
        </article>
      );
    }

    if (s === "intrebare") {
      const fields = ex.fields ?? [];
      const i = fields.findIndex((x) => !x.sure && x.options?.length);
      const fl = fields[i];
      const raw = fl.raw ?? fl.label.match(/„(.+?)”/)?.[1] ?? fl.label;
      return (
        <form className="it ask" action={confirmReport.bind(null, id, r.id)}>
          {ty}
          <div className="t">
            <b>{title(r)}</b>
            <div>{t(`Categoria „${raw}” (${fieldText(fl).value}) nu există la tine. Cu ce o potrivim? Ținem minte pentru rapoartele următoare.`, `The category “${raw}” (${fieldText(fl).value}) isn't one of yours. Which one is it? We'll remember for future reports.`)}</div>
            <div className="opts">
              {fl.options!.map((o) => <button key={o} name={`choice_${i}`} value={o} className={o === fl.choice ? "rec" : undefined}>{o}</button>)}
            </div>
          </div>
          <div className="acts"><button className="ghost" formAction={rejectReport.bind(null, id, r.id)}>{t("Șterge", "Delete")}</button></div>
        </form>
      );
    }

    if (s === "problema") {
      const why = ex.pending
        ? noteText(ex) ?? t("Raportul nu s-a putut citi.", "The report couldn't be read.")
        : (ex.fields ?? []).filter((x) => !x.sure).map((x) => { const ft = fieldText(x); return `${ft.label}: ${ft.value}`; }).join(" · ") || t("Raportul nu se adună.", "The report doesn't add up.");
      return (
        <form className="it bad">
          {ty}
          <div className="t"><b>{title(r)}</b><div><span className="why">{why}</span>{ex.reads === 2 ? t(" L-am citit de două ori.", " We read it twice.") : ""}</div></div>
          <div className="acts">
            <button className="ghost" formAction={rejectReport.bind(null, id, r.id)}>{t("Șterge", "Delete")}</button>
            <button formAction={reextractReport.bind(null, id, r.id)}>{t("Citește din nou", "Read again")}</button>
          </div>
        </form>
      );
    }

    const loss = lost.get(r.id);
    const rate = r.gross && r.commission ? (r.commission / r.gross) * 100 : null;
    const old = s === "inlocuit";
    const plus = ex.cumulative || old ? "" : "+";
    const sub = old
      ? `${time(r)} · ${t("înlocuit de un raport cumulat mai nou", "replaced by a newer cumulative report")}`
      : [
          r.source_kind === "link" ? t(`sincronizat la ${time(r)}`, `synced at ${time(r)}`) : time(r),
          `${lei(r.rows)} ${plural(r.rows, ["rând", "rânduri"], ["row", "rows"])}`,
          ex.cumulative ? t("cumulat de la începutul vânzării", "cumulative since sales opened") : null,
          r.source_kind === "manual" ? t("introdus de organizator", "entered by the organizer") : null,
          ex.reads === 2 ? t("citit de două ori", "read twice") : null,
        ].filter(Boolean).join(" · ");
    return (
      <article className={`it${loss ? " flag" : ""}${old ? " old" : ""}`}>
        {ty}
        <div className="t">
          <b>{title(r)}</b>
          <div>{sub}</div>
          {old ? null : (
            <div className="chk">
              <span>{t("total", "total")}</span>
              <span>{t("prețuri", "prices")}</span>
              {loss ? <span className="w">{t("comision", "commission")} {rate != null ? `${num1(rate)}% · ` : ""}−{money(-loss, lostCur.get(r.id))}</span> : rate != null ? <span>{t("comision", "commission")} {num1(rate)}%</span> : null}
            </div>
          )}
        </div>
        <div className="sum">
          <b>{plus}{lei(r.tickets)}</b><div>{plural(r.tickets, ["bilet", "bilete"], ["ticket", "tickets"])}</div>
          <div className="g">{plus}{r.currencies > 1 ? t("mai multe monede", "several currencies") : money(r.gross, r.currency)}</div>
          {loss ? <Link className="go" href={`/evenimente/${id}/decont`}>{t("Vezi în Decont", "See in Settlement")}</Link> : null}
        </div>
      </article>
    );
  };

  return (
    <>
      {all.some((x) => x.s === "citire") ? <meta httpEquiv="refresh" content="4" /> : null}
      <Header event={pill(event)} active="rapoarte" />
      <div className="wrap pg-rapoarte">
        <div className="lay">
        <aside><AddReport action={uploadReports.bind(null, id)} platforms={platforms.map((p) => ({ id: p.id, name: p.name }))} /></aside>
        <div className="main-col">
        <div className="toolbar">
          <div className="seg">
            {FILTERS.map((k) => {
              const n = all.filter(matches[k]).length;
              return (
                <Link key={k} href={lnk({ f: k === "toate" ? undefined : k, p: undefined })} scroll={false} className={f === k ? "on" : undefined}>
                  {filterLabel(k)}{n ? <em className={k === "rezolvat" ? "w" : k === "diferente" ? "b" : undefined}>{n}</em> : null}
                </Link>
              );
            })}
          </div>
          {used.length > 1 ? (
            <div className="plats">
              {used.map((p) => (
                <Link key={p.id} href={lnk({ pl: plat === p.id ? undefined : p.id, p: undefined })} scroll={false} className={plat === p.id ? "on" : undefined} style={{ ["--c" as string]: pcolor(p.id) }}>
                  <i />{p.name}
                </Link>
              ))}
            </div>
          ) : null}
          <span className="sp" />
          <ReportSearch />
        </div>

        {groups.length ? (
          <div className="feed">
            {groups.map((g) => (
              <section key={g.label}>
                <h4 className="day">{g.label}</h4>
                {g.items.map((x) => <Fragment key={x.r.id}>{row(x)}</Fragment>)}
              </section>
            ))}
          </div>
        ) : (
          <div className="empty">
            <b>{all.length ? t("Niciun raport nu se potrivește.", "No reports match.") : t("Niciun raport încă.", "No reports yet.")}</b>
            <span>{all.length ? t("Schimbă filtrul sau caută altceva.", "Change the filter or search for something else.") : t("Adaugă primul raport. Restul îl facem noi.", "Add your first report. We'll do the rest.")}</span>
            {all.length ? <Link href="?" scroll={false}>{t("Arată toate rapoartele", "Show all reports")}</Link> : null}
          </div>
        )}

        {filtered.length ? (
          <div className="pager">
            <span>{(page - 1) * PAGE + 1}–{Math.min(filtered.length, page * PAGE)} {t("din", "of")} {lei(filtered.length)} {plural(filtered.length, ["raport", "rapoarte"], ["report", "reports"])}</span>
            <Pager page={page} pages={pages} href={(p) => lnk({ p })} />
          </div>
        ) : null}
        </div>
        </div>
      </div>
    </>
  );
}
