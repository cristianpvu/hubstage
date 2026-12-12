import "../../../styles/pages/simulator.css";
import { Header } from "@/components/Header";
import { requireEvent, pill } from "@/server/events";
import { Lege } from "./Lege";

export const dynamic = "force-dynamic";

// „Dacă se schimbă legea”: scenarii legislative pe vânzările reale ale evenimentului. Se deschide din Declarații și
// din Buget; pragul de rentabilitate și deal-ul cu artistul sunt acum în Buget, pe datele reale.
export default async function Simulator({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { id } = await params;
  const sp = await searchParams;
  // Abonamentele bifate vin ca abx=… (repetat); le trecem în ab=a|b.
  if (sp.abx) sp.ab = (Array.isArray(sp.abx) ? sp.abx : [sp.abx]).join("|");
  const event = await requireEvent(id);
  return (
    <>
      <Header event={pill(event)} active="declaratii" />
      <div className="pg-simulator">
        <Lege event={event} sp={sp} />
      </div>
    </>
  );
}
