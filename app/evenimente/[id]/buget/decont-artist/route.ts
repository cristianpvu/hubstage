import { currentUser } from "@/server/session";
import { getEvent } from "@/server/events";
import { budgetReport } from "@/server/calc/buget";
import { computeDeclarations } from "@/server/calc/declaratii";
import { renderDoc } from "@/server/filings/pdf";
import { today } from "@/server/legal/rules";
import { dateRo, lei } from "@/components/format";

// Decontul cu artistul după show: încasări din toate platformele, minus comisioane și taxe, deal-ul, avansul, restul.
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!(await currentUser())) return new Response("neautentificat", { status: 401 });
  const { id } = await params;
  const e = getEvent(id);
  if (!e) return new Response("nu există", { status: 404 });
  const now = today();
  const r = budgetReport(e, now);
  const rep = computeDeclarations(id, now);
  const s = r.settlement;
  const pdf = await renderDoc({
    title: `Decont artist: ${e.name}`,
    subtitle: `${dateRo(e.starts_at)} · ${[e.venue, e.city].filter(Boolean).join(", ")} · calculat la ${dateRo(now)}`,
    sections: [
      { rows: [["Artist", r.budget.deal.artist ?? "—"], ["Deal", s.basis], ["Bilete vândute", lei(rep.totals.tickets)]] },
      { heading: "Încasări, pe platforme", table: { head: ["Platformă", "Bilete", "Brut (lei)", "Comision (lei)"], rows: rep.platforms.map((p) => [p.name, lei(p.tickets), lei(Math.round(p.gross)), lei(Math.round(p.commission))]) } },
      { heading: "Calcul", rows: [
        ["Încasări brute", `${lei(Math.round(rep.totals.gross))} lei`],
        ["− Comisioane platforme", `${lei(Math.round(rep.totals.commission))} lei`],
        ["− Taxe și drepturi (din Declarații)", `${lei(Math.round(rep.dueTotal))} lei${rep.gaps ? ` (${rep.gaps} declarații încă în pregătire)` : ""}`],
        ["= Încasări nete", `${lei(Math.round(s.nbor))} lei`],
        ["Cuvenit artistului", `${lei(Math.round(s.artist))} lei`],
        ["− Avans plătit", `${lei(Math.round(s.avans))} lei`],
        ["= Rest de plată", `${lei(Math.round(s.rest))} lei`],
      ] },
      { small: ["Cifrele vin din rapoartele confirmate ale tuturor platformelor (HubStage). Taxele și drepturile sunt cele din Declarații, calculate din textele oficiale în vigoare."] },
    ],
    signature: { label: "Organizator", name: "" },
  });
  return new Response(Buffer.from(pdf), { headers: { "Content-Type": "application/pdf", "Content-Disposition": `inline; filename="decont-artist-${id}.pdf"` } });
}
