import Link from "next/link";
import "../styles/pages/platforme.css";
import { Header } from "@/components/Header";
import { requireUser } from "@/server/session";
import { platformScores } from "@/server/calc/platforme";
import { today } from "@/server/legal/rules";
import { lei, lei2, money } from "@/components/format";
import { unit } from "@/money";
import { plural, t } from "@/i18n";

export const dynamic = "force-dynamic";

// Platformele de ticketing, comparate pe toate evenimentele: cine vinde, cine reține mai mult decât scrie în contract,
// cine ține banii și cine întârzie. Datele vin din rapoartele și viramentele deja intrate în HubStage.
export default async function Platforme() {
  const user = await requireUser();
  const now = today();
  const { rows, best } = platformScores(now, user.id);
  const pct = (n: number | null) => (n == null ? "—" : `${lei2(Math.round(n * 10) / 10)}%`);
  const trend = (r: (typeof rows)[number]) => (r.prev30 ? Math.round(((r.last30 - r.prev30) / r.prev30) * 100) : null);

  return (
    <>
      <Header active="platforme" />
      <div className="wrap pg-plat">
        <div className="ph">
          <div>
            <h1>{t("Platforme", "Platforms")}</h1>
            <p>{t("Toate platformele pe care vinzi, comparate pe toate evenimentele: cât vinde fiecare, cât reține de fapt, cât îți ține banii și cât de des întârzie. Bun de pus pe masă la negocierea următorului contract.", "Every platform you sell on, compared across all your events: how much each sells, what it actually withholds, how long it holds your money and how often it pays late. Handy to bring to the table when you negotiate the next contract.")}</p>
          </div>
        </div>

        <div className="kpis k4">
          <div className="kpi"><span>{t("Ține banii cel mai puțin", "Holds money the shortest")}</span><b>{best.hold?.name ?? "—"}</b><em>{best.hold ? t(`${best.hold.holdDays} zile de la vânzare la virament`, `${best.hold.holdDays} ${plural(best.hold.holdDays ?? 0, ["zi", "zile"], ["day", "days"])} from sale to payout`) : t("încă fără viramente", "no payouts yet")}</em></div>
          <div className="kpi"><span>{t("Reține cel mai puțin", "Withholds the least")}</span><b>{best.cheapest?.name ?? "—"}</b><em>{best.cheapest ? t(`${pct(best.cheapest.retainedPct)} din încasări, în realitate`, `${pct(best.cheapest.retainedPct)} of revenue, in practice`) : "—"}</em></div>
          <div className="kpi"><span>{t("Crește cel mai repede", "Growing fastest")}</span><b>{best.growing?.name ?? "—"}</b><em>{best.growing ? t(`${trend(best.growing)! >= 0 ? "+" : ""}${trend(best.growing)}% bilete în ultimele 30 de zile`, `${trend(best.growing)! >= 0 ? "+" : ""}${trend(best.growing)}% tickets in the last 30 days`) : t("prea puține date", "not enough data")}</em></div>
          {(() => { const o = rows.reduce((a, r) => a + r.overcharged, 0); return <div className={`kpi${o ? " hot" : ""}`}><span>{t("Reținut peste contract", "Withheld above contract")}</span><b>{lei(Math.round(o))}<small>{unit("RON")}</small></b><em>{o ? `${rows.filter((r) => r.overcharged).map((r) => r.name).join(", ")} · ${t("de cerut înapoi", "to claim back")}` : t("toate platformele respectă contractul", "every platform sticks to the contract")}</em></div>; })()}
        </div>

        <div className="panel">
          <div className="ph2"><h3>{t("Cine vinde biletele tale", "Who sells your tickets")}</h3><div className="r"><span className="sub">{t("din încasări, pe toate evenimentele", "share of revenue, across all events")}</span></div></div>
          <div className="share">
            {rows.map((r) => <i key={r.id} style={{ width: `${r.share * 100}%`, background: r.color ?? "var(--accent)" }} title={`${r.name}: ${Math.round(r.share * 100)}%`} />)}
          </div>
          <div className="share-l">
            {rows.map((r) => <span key={r.id}><i style={{ background: r.color ?? "var(--accent)" }} />{r.name} <b>{Math.round(r.share * 100)}%</b></span>)}
          </div>
        </div>

        <div className="panel">
          <div className="ph2"><h3>{t("Fișa fiecărei platforme", "Platform by platform")}</h3><div className="r"><span className="sub">{t("sumele în lei; vânzările în altă monedă la cursul BNR", "amounts in RON; other currencies at the BNR rate")}</span></div></div>
          <div className="scroll">
            <table className="dt">
              <thead><tr>
                <th className="l">{t("Platformă", "Platform")}</th><th>{t("Evenimente", "Events")}</th><th>{t("Bilete", "Tickets")}</th><th>{t("Încasat", "Revenue")}</th><th>{t("Preț mediu", "Avg price")}</th>
                <th>{t("Comision real", "Real commission")}</th><th>{t("În contract", "In contract")}</th><th>{t("Peste contract", "Above contract")}</th><th>{t("Ține banii", "Holds money")}</th><th>{t("La platformă acum", "Held now")}</th><th>{t("Viramente întârziate", "Late payouts")}</th><th>{t("30 de zile", "30 days")}</th>
              </tr></thead>
              <tbody>
                {rows.map((r) => {
                  const tr = trend(r);
                  const over = r.retainedPct != null && r.contractPct != null && r.retainedPct - r.contractPct > 0.05;
                  return (
                    <tr key={r.id}>
                      <td className="l"><b className="pn" style={{ ["--c" as string]: r.color ?? "var(--accent)" }}>{r.name}</b></td>
                      <td>{r.events}</td>
                      <td>{lei(r.tickets)}</td>
                      <td>{lei(Math.round(r.gross))}</td>
                      <td>{lei(Math.round(r.avgPrice))}</td>
                      <td style={over ? { color: "var(--bad)" } : undefined}>{pct(r.retainedPct)}</td>
                      <td>{pct(r.contractPct)}</td>
                      <td>{r.overcharged ? <span className="tag bad">{money(Math.round(r.overcharged))}</span> : <span className="sub2">—</span>}</td>
                      <td>{r.holdDays != null ? `${r.holdDays} ${plural(r.holdDays, ["zi", "zile"], ["day", "days"])}` : "—"}</td>
                      <td>{lei(Math.round(r.atPlatform))}</td>
                      <td>{r.latePayouts ? <span className="tag warn">{r.latePayouts}{r.lateAmount ? ` · ${money(Math.round(r.lateAmount))}` : ""}</span> : <span className="sub2">{t("niciunul", "none")}</span>}</td>
                      <td>{lei(r.last30)}{tr != null ? <span className="sub2" style={{ color: tr >= 0 ? "var(--ok)" : "var(--bad)" }}>{tr >= 0 ? "+" : "−"}{Math.abs(tr)}% {t("față de luna dinainte", "vs the month before")}</span> : null}</td>
                    </tr>
                  );
                })}
                {!rows.length ? <tr><td className="l sub" colSpan={12}>{t("Încă nu sunt vânzări. Fișele apar după primele rapoarte.", "No sales yet. Platforms appear here after the first reports.")}</td></tr> : null}
              </tbody>
            </table>
          </div>
          <p className="sub" style={{ marginTop: 10 }}>
            {t("„Comision real” e cât a reținut platforma din încasări, din rapoartele ei; „în contract” e procentul din contractele evenimentelor. „Ține banii” e media, ponderată cu suma, de la vânzare până la virament. Diferențele se recuperează din ", "Real commission is what the platform actually withheld from revenue, per its own reports; In contract is the rate in your event contracts. Holds money is the amount-weighted average from sale to payout. Differences are recovered from each event's ")}<Link href="/evenimente">{t("Decont", "Settlement")}</Link>{t(", iar ofertele noi se compară în Canale.", " page, and new offers are compared under Channels.")}
          </p>
        </div>
      </div>
    </>
  );
}
