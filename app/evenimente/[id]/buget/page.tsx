import Link from "next/link";
import "../../../styles/pages/buget.css";
import { Header } from "@/components/Header";
import { requireEvent, pill } from "@/server/events";
import { budgetReport, COST_CATS, type Column } from "@/server/calc/buget";
import { today } from "@/server/legal/rules";
import { lei, signed } from "@/components/format";
import { costAction, dealAction, incomeAction, removeLineAction, togglePaidAction } from "./actions";

export const dynamic = "force-dynamic";

// Bugetul evenimentului: rezultatul acum, la eveniment și la sală plină, pragul pe datele reale, deal-ul cu artistul
// și decontul cu el, costurile și alte venituri. Ce știm din date (încasări, comisioane, taxe, reclame) intră singur.
const ROWS: [keyof Column, string, 1 | -1, string?][] = [
  ["gross", "Bilete (toate platformele)", 1],
  ["otherIncome", "Alte venituri (sponsori, granturi)", 1],
  ["commission", "Comisioane platforme", -1, "din contracte / rapoarte"],
  ["taxes", "Taxe și drepturi", -1, "din Declarații"],
  ["marketing", "Reclame", -1, "bugetele din linkurile de tracking"],
  ["artist", "Artist", -1, "după deal"],
  ["fixed", "Alte costuri", -1, "lista de mai jos"],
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
            <h1>Buget</h1>
            <p>Cât câștigi sau pierzi din {event.name}: acum, la eveniment și la sală plină. Vânzările, comisioanele, taxele și reclamele intră singure; tu adaugi costurile și deal-ul cu artistul.</p>
          </div>
          <div style={{ textAlign: "right" }}>
            <span className="sub">Rezultat estimat la eveniment</span>
            <div className="big" style={{ fontSize: 56, color: prog.result >= 0 ? "var(--ok)" : "var(--bad)" }}>{signed(Math.round(prog.result))} lei</div>
            <span className="sub">{lei(prog.tickets)} bilete după prognoză{r.taxGaps ? " · taxe parțiale" : ""}</span>
          </div>
        </div>
        {eroare ? <p className="tag bad" style={{ marginBottom: 12 }}>{eroare}</p> : null}

        <div className="g2">
          <div className="panel">
            <div className="ph2"><h3>Venituri și costuri</h3></div>
            <table className="dt">
              <thead><tr><th className="l" />{r.columns.map((c) => <th key={c.key}>{c.label}<span className="sub2">{lei(c.tickets)} bilete</span></th>)}</tr></thead>
              <tbody>
                {ROWS.map(([k, label, sign, hint]) => (
                  <tr key={k}>
                    <td className="l">{label}{hint ? <span className="sub2">{hint}</span> : null}</td>
                    {r.columns.map((c) => <td key={c.key} style={sign < 0 ? { color: "var(--m)" } : undefined}>{sign < 0 && (c[k] as number) ? "−" : ""}{lei(Math.round(c[k] as number))}</td>)}
                  </tr>
                ))}
                <tr className="tot">
                  <td className="l"><b>Rezultat</b></td>
                  {r.columns.map((c) => <td key={c.key}><b style={{ color: c.result >= 0 ? "var(--ok)" : "var(--bad)" }}>{signed(Math.round(c.result))}</b></td>)}
                </tr>
              </tbody>
            </table>
            <p className="sub" style={{ marginTop: 8 }}>
              Pe scenarii, taxele și comisioanele păstrează ponderea de acum ({Math.round(r.taxShare * 100)}% și {Math.round(r.commissionShare * 100)}% din încasări). Sumele exacte sunt în <Link href={`/evenimente/${id}/declaratii`}>Declarații</Link>.
            </p>
          </div>

          <div className="panel be">
            <div className="ph2"><h3>Pragul de rentabilitate</h3></div>
            {r.breakEven == null ? <p className="sub">Adaugă prețurile categoriilor și costurile ca să calculăm pragul.</p> : (
              <>
                <div className="be-n"><b>{lei(r.breakEven)}</b><span>bilete ca să ieși pe zero{r.capacity ? ` · ${Math.round((r.breakEven / r.capacity) * 100)}% din sală` : ""}</span></div>
                {r.capacity ? (
                  <div className="be-bar">
                    <i style={{ width: `${soldP}%` }} />
                    {beP != null ? <b style={{ left: `${beP}%` }} title="pragul" /> : null}
                  </div>
                ) : null}
                <p className={r.sold >= r.breakEven ? "ok" : "warnline"}>
                  {r.sold >= r.breakEven
                    ? `Ai trecut de prag: fiecare bilet în plus aduce ~${lei(Math.round(r.perTicketNet))} lei (după comision și taxe).`
                    : `Îți mai trebuie ${lei(r.breakEven - r.sold)} bilete${r.daysToBreakEven != null ? `: la ritmul ultimei săptămâni, în ~${r.daysToBreakEven} zile` : ""}.`}
                </p>
              </>
            )}
            <p className="sub" style={{ marginTop: 10 }}>Vrei să vezi ce se schimbă dacă se modifică o taxă? <Link href={`/evenimente/${id}/simulator?mod=lege`}>Dacă se schimbă legea →</Link></p>
          </div>
        </div>

        <div className="g2">
          <form className="panel" id="deal" action={dealAction.bind(null, id)}>
            <div className="ph2"><h3>Deal-ul cu artistul</h3></div>
            <div className="fg">
              <label>Artist<input name="artist" defaultValue={d.artist ?? ""} placeholder="numele de scenă" /></label>
              <label>Tip
                <select name="tip" defaultValue={d.tip}>
                  <option value="fix">Onorariu fix</option>
                  <option value="procent">Procent din încasările nete</option>
                  <option value="versus">Garanție sau procent (cel mai mare)</option>
                </select>
              </label>
              <label>Onorariu / garanție (lei)<input name="garantie" inputMode="numeric" defaultValue={d.garantie || ""} /></label>
              <label>Procent (%)<input name="procent" inputMode="decimal" defaultValue={d.procent || ""} /></label>
              <label>Avans plătit (lei)<input name="avans" inputMode="numeric" defaultValue={d.avans || ""} /></label>
            </div>
            <button className="btn">Salvează deal-ul</button>
          </form>

          <div className="panel">
            <div className="ph2"><h3>Decontul cu artistul</h3><div className="r"><a className="btn" href={`/evenimente/${id}/buget/decont-artist`} target="_blank" rel="noreferrer">Decont (PDF)</a></div></div>
            <div className="st">
              <div><span>Încasări nete</span><b>{lei(Math.round(r.settlement.nbor))}</b><em>brut − comisioane − taxe, din toate platformele</em></div>
              <div><span>Cuvenit artistului</span><b>{lei(Math.round(r.settlement.artist))}</b><em>{r.settlement.basis}</em></div>
              <div><span>Avans plătit</span><b>{lei(Math.round(r.settlement.avans))}</b></div>
              <div className="res"><span>Rest de plată</span><b>{lei(Math.round(r.settlement.rest))}</b></div>
            </div>
            <p className="sub" style={{ marginTop: 8 }}>Pe vânzările confirmate de azi. După eveniment, decontul din PDF e cel de semnat cu artistul sau agentul.</p>
          </div>
        </div>

        <div className="panel" id="costuri">
          <div className="ph2"><h3>Costuri și alte venituri</h3><div className="r"><span className="tag">{lei(Math.round(toPay))} lei de plătit</span></div></div>
          <table className="dt">
            <thead><tr><th className="l">Ce</th><th className="l">Categorie</th><th>Sumă</th><th className="l">Stare</th><th /></tr></thead>
            <tbody>
              {r.budget.venituri.map((v) => (
                <tr key={v.id}><td className="l">{v.nume}</td><td className="l"><span className="tag ok">venit</span></td><td>+{lei(Math.round(v.suma))}</td>
                  <td className="l"><form action={togglePaidAction.bind(null, id, v.id)}><button className={`chip${v.incasat ? " on" : ""}`}>{v.incasat ? "încasat" : "de încasat"}</button></form></td>
                  <td><form action={removeLineAction.bind(null, id, v.id)}><button className="x" aria-label={`Șterge ${v.nume}`}>×</button></form></td></tr>
              ))}
              {r.budget.costuri.map((c) => (
                <tr key={c.id}><td className="l">{c.nume}</td><td className="l">{c.categorie}</td><td>−{lei(Math.round(c.suma))}</td>
                  <td className="l"><form action={togglePaidAction.bind(null, id, c.id)}><button className={`chip${c.platit ? " on" : ""}`}>{c.platit ? "plătit" : "de plătit"}</button></form></td>
                  <td><form action={removeLineAction.bind(null, id, c.id)}><button className="x" aria-label={`Șterge ${c.nume}`}>×</button></form></td></tr>
              ))}
              {r.adSpend ? <tr><td className="l">Reclame (din linkurile de tracking)</td><td className="l">Marketing</td><td>−{lei(Math.round(r.adSpend))}</td><td className="l"><span className="sub2">automat, din Marketing</span></td><td /></tr> : null}
              {!r.budget.costuri.length && !r.budget.venituri.length ? <tr><td className="l sub" colSpan={5}>Niciun cost adăugat. Începe cu sala, producția și securitatea.</td></tr> : null}
            </tbody>
          </table>
          <div className="adds">
            <form action={costAction.bind(null, id)}>
              <select name="categorie" aria-label="Categorie">{COST_CATS.map((c) => <option key={c}>{c}</option>)}</select>
              <input name="nume" placeholder="ce anume (ex. chirie sală)" />
              <input name="suma" inputMode="numeric" placeholder="lei" required />
              <label className="ck"><input type="checkbox" name="platit" />plătit</label>
              <button className="btn">Adaugă cost</button>
            </form>
            <form action={incomeAction.bind(null, id)}>
              <input name="nume" placeholder="sponsor, grant, bar, merch…" required />
              <input name="suma" inputMode="numeric" placeholder="lei" required />
              <label className="ck"><input type="checkbox" name="incasat" />încasat</label>
              <button className="btn">Adaugă venit</button>
            </form>
          </div>
        </div>
      </div>
    </>
  );
}
