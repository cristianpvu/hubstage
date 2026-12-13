import { currentUser } from "@/server/session";
import { ownEvent } from "@/server/events";
import { budgetReport } from "@/server/calc/buget";
import { computeDeclarations } from "@/server/calc/declaratii";
import { renderDoc } from "@/server/filings/pdf";
import { today } from "@/server/legal/rules";
import { dateRo, lei, money } from "@/components/format";
import { t } from "@/i18n";
import { unit } from "@/money";

// Decontul cu artistul după show: încasări din toate platformele, minus comisioane și taxe, deal-ul, avansul, restul.
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!(await currentUser())) return new Response(t("neautentificat", "not signed in"), { status: 401 });
  const { id } = await params;
  const e = await ownEvent(id);
  if (!e) return new Response(t("nu există", "not found"), { status: 404 });
  const now = today();
  const r = budgetReport(e, now);
  const rep = computeDeclarations(id, now);
  const s = r.settlement;
  const pdf = await renderDoc({
    title: t(`Decont artist: ${e.name}`, `Artist settlement: ${e.name}`),
    subtitle: `${dateRo(e.starts_at)} · ${[e.venue, e.city].filter(Boolean).join(", ")} · ${t("calculat la", "calculated on")} ${dateRo(now)}`,
    sections: [
      { rows: [[t("Artist", "Artist"), r.budget.deal.artist ?? "—"], [t("Deal", "Deal"), s.basis], [t("Bilete vândute", "Tickets sold"), lei(rep.totals.tickets)]] },
      { heading: t("Încasări, pe platforme", "Revenue by platform"), table: { head: [t("Platformă", "Platform"), t("Bilete", "Tickets"), `${t("Brut", "Gross")} (${unit("RON")})`, `${t("Comision", "Commission")} (${unit("RON")})`], rows: rep.platforms.map((p) => [p.name, lei(p.tickets), lei(Math.round(p.gross)), lei(Math.round(p.commission))]) } },
      { heading: t("Calcul", "Calculation"), rows: [
        [t("Încasări brute", "Gross revenue"), `${money(Math.round(rep.totals.gross))}`],
        [t("− Comisioane platforme", "− Platform commissions"), `${money(Math.round(rep.totals.commission))}`],
        [t("− Taxe și drepturi (din Declarații)", "− Taxes and royalties (from Taxes)"), `${money(Math.round(rep.dueTotal))}${rep.gaps ? t(` (${rep.gaps} declarații încă în pregătire)`, ` (${rep.gaps} returns still being prepared)`) : ""}`],
        [t("= Încasări nete", "= Net revenue"), `${money(Math.round(s.nbor))}`],
        [t("Cuvenit artistului", "Due to the artist"), `${money(Math.round(s.artist))}`],
        [t("− Avans plătit", "− Advance paid"), `${money(Math.round(s.avans))}`],
        [t("= Rest de plată", "= Balance to pay"), `${money(Math.round(s.rest))}`],
      ] },
      { small: [t("Cifrele vin din rapoartele confirmate ale tuturor platformelor. Taxele și drepturile sunt cele din Declarații, calculate din textele oficiale în vigoare.", "Figures come from every platform's confirmed reports. Taxes and royalties are those in Taxes, calculated from the official texts in force.")] },
    ],
    signature: { label: t("Organizator", "Organizer"), name: "" },
  });
  return new Response(Buffer.from(pdf), { headers: { "Content-Type": "application/pdf", "Content-Disposition": `inline; filename="${t("decont-artist", "artist-settlement")}-${id}.pdf"` } });
}
