import { notFound } from "next/navigation";
import { Header } from "@/components/Header";
import { requireEvent, pill } from "@/server/events";

// Ecranele încă neconstruite: arată ce trebuie făcut și trimit la prototipul static, care e referința de design.
const TODO: Record<string, { title: string; what: string }> = {
  rapoarte: { title: "Rapoarte", what: "Încărcarea rapoartelor (PDF / XLS / capturi / link public iaBilet), extragerea cu Claude în sales_lines, câmpurile nesigure marcate pentru confirmare." },
  decont: { title: "Decont", what: "Ce trebuia virat vs. ce s-a virat, pe platforme, din contracte (comision) și rapoarte. Diferențele cu email de reclamație gata scris." },
  simulator: { title: "Simulator", what: "Prag de rentabilitate: onorariu, sală, producție, taxe (din regulile verificate), comisioane; categorii de preț." },
  chitanta: { title: "Chitanță", what: "Bonul public „unde merg banii din biletul tău”, din declarațiile calculate; export story 9:16 și postare 1:1, link public." },
};

export default async function Sectiune({ params }: { params: Promise<{ id: string; sectiune: string }> }) {
  const { id, sectiune } = await params;
  const t = TODO[sectiune];
  if (!t) notFound();
  const event = await requireEvent(id);
  return (
    <>
      <Header event={pill(event)} active={sectiune} />
      <div className="wrap">
        <div className="ph"><div><h1>{t.title}</h1><p>În lucru.</p></div></div>
        <div className="wip">
          <b>De construit:</b> {t.what}
          <br /><br />
          Referința vizuală: <a href={`/prototip/${sectiune}.html`} style={{ borderBottom: "1px solid var(--accent)" }}>prototipul {t.title}</a>. Planul: ARHITECTURA.md.
        </div>
      </div>
    </>
  );
}
