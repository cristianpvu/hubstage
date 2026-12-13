import "../../styles/pages/eveniment-nou.css";
import { Header } from "@/components/Header";
import { catalog } from "@/server/channels";
import { requireUser } from "@/server/session";
import { listVenues, zoneCapacities } from "@/server/venues";
import { NewEventForm } from "./NewEventForm";
import { t } from "@/i18n";

export const dynamic = "force-dynamic";

export default async function EvenimentNou() {
  const user = await requireUser();
  const platforms = catalog(user.id).filter((p) => p.kind === "platforma").map(({ id, name }) => ({ id, name }));
  const venues = listVenues().map(({ zones, ...v }) => ({ ...v, zones: zoneCapacities(zones) }));
  return (
    <>
      <Header />
      <div className="wrap pg-eveniment-nou">
        <div className="ph"><div><h1>{t("Eveniment nou", "New event")}</h1><p>{t("Încarcă afișul. Din el luăm culorile evenimentului; tu completezi detaliile.", "Upload the poster. We take the event's colours from it; you fill in the details.")}</p></div></div>
        <NewEventForm platforms={platforms} venues={venues} />
      </div>
    </>
  );
}
