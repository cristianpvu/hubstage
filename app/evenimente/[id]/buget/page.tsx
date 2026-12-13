import Link from "next/link";
import "../../../styles/pages/buget.css";
import { Header } from "@/components/Header";
import { requireEvent, pill } from "@/server/events";
import { budgetReport, COST_CATS, costCatName, type Column } from "@/server/calc/buget";
import { today } from "@/server/legal/rules";
import { lei, money, signed } from "@/components/format";
import { t } from "@/i18n";
import { unit } from "@/money";
import { costAction, dealAction, incomeAction, removeLineAction, togglePaidAction } from "./actions";

export const dynamic = "force-dynamic";

// Bugetul evenimentului: rezultatul acum, la eveniment și la sală plină, pragul pe datele reale, deal-ul cu artistul
// și decontul cu el, costurile și alte venituri. Ce știm din date (încasări, comisioane, taxe, reclame) intră singur.
const ROWS = (): [keyof Column, string, 1 | -1, string?][] => [
  ["gross", t("Bilete (toate platformele)", "Tickets (all platforms)"), 1],
  ["otherIncome", t("Alte venituri (sponsori, granturi)", "Other income (sponsors, grants)"), 1],
  ["commission", t("Comisioane platforme", "Platform commissions"), -1, t("din contracte / rapoarte", "from contracts / reports")],
  ["taxes", t("Taxe și drepturi", "Taxes and royalties"), -1, t("din Declarații", "from Taxes")],
  ["marketing", t("Reclame", "Ads"), -1, t("bugetele din linkurile de tracking", "budgets from tracking links")],
  ["artist", t("Artist", "Artist"), -1, t("după deal", "per the deal")],
  ["fixed", t("Alte costuri", "Other costs"), -1, t("lista de mai jos", "list below")],
];

export default async function Buget({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ eroare?: string }> }) {
  const { id } = await params;
  const { eroare } = await searchParams;
  const event = await requireEvent(id);
  const r = budgetReport(event, today());
  const prog = r.columns.find((c) => c.key === "prognoza")!;
  const d = r.budget.deal;
  const beP = r.breakEven != null && r.capacity ? Math.min(100, (r.breakEven / r.capacity) * 100) : null;
  const soldP = r.capacity ? Math.min(100, (r.sold / r.capacity) * 100) : 0;
  const toPay = r.budget.costuri.filter((c) => !c.platit).reduce((a, c) => a + c.suma, 0);

  return (
    <>
      <Header event={pill(event)} active="buget" />
      <div className="wrap pg-buget">
        <div className="ph">
          <div>
            <h1>{t("Buget", "Budget")}</h1>
            <p>{t(`Cât câștigi sau pierzi din ${event.name}: acum, la eveniment și la sală plină. Vânzările, comisioanele, taxele și reclamele intră singure; tu adaugi costurile și deal-ul cu artistul.`, `What you make or lose on ${event.name}: now, at the event and with a full house. Sales, commissions, taxes and ads come in automatically; you add costs and the artist deal.`)}</p>
          </div>
          <div style={{ textAlign: "right" }}>
            <span className="sub">{t("Rezultat estimat la eveniment", "Estimated result at the event")}</span>
            <div className="big" style={{ fontSize: 56, color: prog.result >= 0 ? "var(--ok)" : "var(--bad)" }}>{signed(Math.round(prog.result))} lei</div>
            <span className="sub">{t(`${lei(prog.tickets)} bilete după prognoză`, `${lei(prog.tickets)} tickets forecast`)}{r.taxGaps ? t(" · taxe parțiale", " · taxes partial") : ""}</span>
          </div>
        </div>
        {eroare ? <p className="tag bad" style={{ marginBottom: 12 }}>{eroare}</p> : null}

        <div className="g2">
          <div className="panel">
            <div className="ph2"><h3>{t("Venituri și costuri", "Income and costs")}</h3></div>
            <table className="dt">
              <thead><tr><th className="l" />{r.columns.map((c) => <th key={c.key}>{c.label}<span className="sub2">{lei(c.tickets)} {t("bilete", "tickets")}</span></th>)}</tr></thead>
              <tbody>
                {ROWS().map(([k, label, sign, hint]) => (
                  <tr key={k}>
                    <td className="l">{label}{hint ? <span className="sub2">{hint}</span> : null}</td>
                    {r.columns.map((c) => <td key={c.key} style={sign < 0 ? { color: "var(--m)" } : undefined}>{sign < 0 && (c[k] as number) ? "−" : ""}{lei(Math.round(c[k] as number))}</td>)}
                  </tr>
                ))}
                <tr className="tot">
                  <td className="l"><b>{t("Rezultat", "Result")}</b></td>
                  {r.columns.map((c) => <td key={c.key}><b style={{ color: c.result >= 0 ? "var(--ok)" : "var(--bad)" }}>{signed(Math.round(c.result))}</b></td>)}
                </tr>
              </tbody>
            </table>
            <p className="sub" style={{ marginTop: 8 }}>
              {t(`Pe scenarii, taxele și comisioanele păstrează ponderea de acum (${Math.round(r.taxShare * 100)}% și ${Math.round(r.commissionShare * 100)}% din încasări). Sumele exacte sunt în `, `In the scenarios, taxes and commissions keep today's share (${Math.round(r.taxShare * 100)}% and ${Math.round(r.commissionShare * 100)}% of revenue). Exact amounts are under `)}<Link href={`/evenimente/${id}/declaratii`}>{t("Declarații", "Taxes")}</Link>.
            </p>
          </div>

          <div className="panel be">
            <div className="ph2"><h3>{t("Pragul de rentabilitate", "Break-even")}</h3></div>
            {r.breakEven == null ? <p className="sub">{t("Adaugă prețurile categoriilor și costurile ca să calculăm pragul.", "Add category prices and costs to work out the break-even point.")}</p> : (
              <>
                <div className="be-n"><b>{lei(r.breakEven)}</b><span>{t("bilete ca să ieși pe zero", "tickets to break even")}{r.capacity ? t(` · ${Math.round((r.breakEven / r.capacity) * 100)}% din sală`, ` · ${Math.round((r.breakEven / r.capacity) * 100)}% of capacity`) : ""}</span></div>
                {r.capacity ? (
                  <div className="be-bar">
                    <i style={{ width: `${soldP}%` }} />
                    {beP != null ? <b style={{ left: `${beP}%` }} title={t("pragul", "break-even")} /> : null}
                  </div>
                ) : null}
                <p className={r.sold >= r.breakEven ? "ok" : "warnline"}>
                  {r.sold >= r.breakEven
                    ? t(`Ai trecut de prag: fiecare bilet în plus aduce ~${money(Math.round(r.perTicketNet))} (după comision și taxe).`, `You're past break-even: every extra ticket brings in ~${money(Math.round(r.perTicketNet))} (after commission and taxes).`)
                    : t(`Îți mai trebuie ${lei(r.breakEven - r.sold)} bilete${r.daysToBreakEven != null ? `: la ritmul ultimei săptămâni, în ~${r.daysToBreakEven} zile` : ""}.`, `You need ${lei(r.breakEven - r.sold)} more tickets${r.daysToBreakEven != null ? `: at last week's pace, in ~${r.daysToBreakEven} days` : ""}.`)}
                </p>
              </>
            )}
            <p className="sub" style={{ marginTop: 10 }}>{t("Vrei să vezi ce se schimbă dacă se modifică o taxă?", "Want to see what changes if a tax changes?")} <Link href={`/evenimente/${id}/simulator?mod=lege`}>{t("Dacă se schimbă legea", "If the law changes")}</Link></p>
          </div>
        </div>

        <div className="g2">
          <form className="panel" id="deal" action={dealAction.bind(null, id)}>
            <div className="ph2"><h3>{t("Deal-ul cu artistul", "Artist deal")}</h3></div>
            <div className="fg">
              <label>{t("Artist", "Artist")}<input name="artist" defaultValue={d.artist ?? ""} placeholder={t("numele de scenă", "stage name")} /></label>
              <label>{t("Tip", "Type")}
                <select name="tip" defaultValue={d.tip}>
                  <option value="fix">{t("Onorariu fix", "Flat fee")}</option>
                  <option value="procent">{t("Procent din încasările nete", "Percentage of net revenue")}</option>
                  <option value="versus">{t("Garanție sau procent (cel mai mare)", "Guarantee or percentage (whichever is higher)")}</option>
                </select>
              </label>
              <label>{t("Onorariu / garanție", "Fee / guarantee")} ({unit("RON")})<input name="garantie" inputMode="numeric" defaultValue={d.garantie || ""} /></label>
              <label>{t("Procent (%)", "Percentage (%)")}<input name="procent" inputMode="decimal" defaultValue={d.procent || ""} /></label>
              <label>{t("Avans plătit", "Advance paid")} ({unit("RON")})<input name="avans" inputMode="numeric" defaultValue={d.avans || ""} /></label>
            </div>
            <button className="btn">{t("Salvează deal-ul", "Save deal")}</button>
          </form>

          <div className="panel">
            <div className="ph2"><h3>{t("Decontul cu artistul", "Artist settlement")}</h3><div className="r"><a className="btn" href={`/evenimente/${id}/buget/decont-artist`} target="_blank" rel="noreferrer">{t("Decont (PDF)", "Settlement (PDF)")}</a></div></div>
            <div className="st">
              <div><span>{t("Încasări nete", "Net revenue")}</span><b>{lei(Math.round(r.settlement.nbor))}</b><em>{t("brut − comisioane − taxe, din toate platformele", "gross − commissions − taxes, across all platforms")}</em></div>
              <div><span>{t("Cuvenit artistului", "Due to the artist")}</span><b>{lei(Math.round(r.settlement.artist))}</b><em>{r.settlement.basis}</em></div>
              <div><span>{t("Avans plătit", "Advance paid")}</span><b>{lei(Math.round(r.settlement.avans))}</b></div>
              <div className="res"><span>{t("Rest de plată", "Balance to pay")}</span><b>{lei(Math.round(r.settlement.rest))}</b></div>
            </div>
            <p className="sub" style={{ marginTop: 8 }}>{t("Pe vânzările confirmate de azi. După eveniment, decontul din PDF e cel de semnat cu artistul sau agentul.", "Based on sales confirmed today. After the event, the PDF settlement is the one to sign with the artist or agent.")}</p>
          </div>
        </div>

        <div className="panel" id="costuri">
          <div className="ph2"><h3>{t("Costuri și alte venituri", "Costs and other income")}</h3><div className="r"><span className="tag">{t(`${money(Math.round(toPay))} de plătit`, `${money(Math.round(toPay))} to pay`)}</span></div></div>
          <table className="dt">
            <thead><tr><th className="l">{t("Ce", "What")}</th><th className="l">{t("Categorie", "Category")}</th><th>{t("Sumă", "Amount")}</th><th className="l">{t("Stare", "Status")}</th><th /></tr></thead>
            <tbody>
              {r.budget.venituri.map((v) => (
                <tr key={v.id}><td className="l">{v.nume}</td><td className="l"><span className="tag ok">{t("venit", "income")}</span></td><td>+{lei(Math.round(v.suma))}</td>
                  <td className="l"><form action={togglePaidAction.bind(null, id, v.id)}><button className={`chip${v.incasat ? " on" : ""}`}>{v.incasat ? t("încasat", "received") : t("de încasat", "to collect")}</button></form></td>
                  <td><form action={removeLineAction.bind(null, id, v.id)}><button className="x" aria-label={t(`Șterge ${v.nume}`, `Remove ${v.nume}`)}>×</button></form></td></tr>
              ))}
              {r.budget.costuri.map((c) => (
                <tr key={c.id}><td className="l">{c.nume}</td><td className="l">{costCatName(c.categorie)}</td><td>−{lei(Math.round(c.suma))}</td>
                  <td className="l"><form action={togglePaidAction.bind(null, id, c.id)}><button className={`chip${c.platit ? " on" : ""}`}>{c.platit ? t("plătit", "paid") : t("de plătit", "to pay")}</button></form></td>
                  <td><form action={removeLineAction.bind(null, id, c.id)}><button className="x" aria-label={t(`Șterge ${c.nume}`, `Remove ${c.nume}`)}>×</button></form></td></tr>
              ))}
              {r.adSpend ? <tr><td className="l">{t("Reclame (din linkurile de tracking)", "Ads (from tracking links)")}</td><td className="l">Marketing</td><td>−{lei(Math.round(r.adSpend))}</td><td className="l"><span className="sub2">{t("automat, din Marketing", "automatic, from Marketing")}</span></td><td /></tr> : null}
              {!r.budget.costuri.length && !r.budget.venituri.length ? <tr><td className="l sub" colSpan={5}>{t("Niciun cost adăugat. Începe cu sala, producția și securitatea.", "No costs added yet. Start with the venue, production and security.")}</td></tr> : null}
            </tbody>
          </table>
          <div className="adds">
            <form action={costAction.bind(null, id)}>
              <select name="categorie" aria-label={t("Categorie", "Category")}>{COST_CATS.map((c) => <option key={c} value={c}>{costCatName(c)}</option>)}</select>
              <input name="nume" placeholder={t("ce anume (ex. chirie sală)", "what exactly (e.g. venue hire)")} />
              <input name="suma" inputMode="numeric" placeholder={unit("RON")} required />
              <label className="ck"><input type="checkbox" name="platit" />{t("plătit", "paid")}</label>
              <button className="btn">{t("Adaugă cost", "Add cost")}</button>
            </form>
            <form action={incomeAction.bind(null, id)}>
              <input name="nume" placeholder={t("sponsor, grant, bar, merch…", "sponsor, grant, bar, merch…")} required />
              <input name="suma" inputMode="numeric" placeholder={unit("RON")} required />
              <label className="ck"><input type="checkbox" name="incasat" />{t("încasat", "received")}</label>
              <button className="btn">{t("Adaugă venit", "Add income")}</button>
            </form>
          </div>
        </div>
      </div>
    </>
  );
}
