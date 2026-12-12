import "../../styles/pages/eveniment-nou.css";
import { Header } from "@/components/Header";
import { catalog } from "@/server/channels";
import { requireUser } from "@/server/session";
import { listVenues, zoneCapacities } from "@/server/venues";
import { NewEventForm } from "./NewEventForm";

export const dynamic = "force-dynamic";

export default async function EvenimentNou() {
  const user = await requireUser();
  const platforms = catalog(user.id).filter((p) => p.kind === "platforma").map(({ id, name }) => ({ id, name }));
  const venues = listVenues().map(({ zones, ...v }) => ({ ...v, zones: zoneCapacities(zones) }));
  return (
    <>
      <Header />
      <div className="wrap pg-eveniment-nou">
        <div className="ph"><div><h1>Eveniment nou</h1><p>Încarcă afișul. Din el luăm culorile evenimentului; tu completezi detaliile.</p></div></div>
        <NewEventForm platforms={platforms} venues={venues} />
      </div>
    </>
  );
}
