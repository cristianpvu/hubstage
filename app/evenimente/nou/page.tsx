import "../../styles/pages/eveniment-nou.css";
import { Header } from "@/components/Header";
import { catalog } from "@/server/channels";
import { requireUser } from "@/server/session";
import { listVenues, zoneCapacities } from "@/server/venues";
import { NewEventForm } from "./NewEventForm";
import { t } from "@/i18n";
import { packs } from "@/server/legal/jurisdiction-scope";

export const dynamic = "force-dynamic";

export default async function EvenimentNou() {
  const user = await requireUser();
  const platforms = catalog(user.id).filter((p) => p.kind === "platforma").map(({ id, name }) => ({ id, name }));
  // Țările pentru care avem pachet de obligații (România prima); evenimentul ia obligațiile țării alese.
  const countries = [...packs().values()].filter((p) => p.tara !== "EU").map((p) => ({ code: p.tara, name: p.nume })).sort((a, b) => (a.code === "RO" ? -1 : b.code === "RO" ? 1 : a.name.localeCompare(b.name)));
  const venues = listVenues().map(({ zones, ...v }) => ({ ...v, zones: zoneCapacities(zones) }));
  return (
    <>
      <Header />
      <div className="wrap pg-eveniment-nou">
        <div className="ph"><div><h1>{t("Eveniment nou", "New event")}</h1><p>{t("Încarcă afișul. Din el luăm culorile evenimentului; tu completezi detaliile.", "Upload the poster. We take the event's colours from it; you fill in the details.")}</p></div></div>
        <NewEventForm platforms={platforms} venues={venues} countries={countries} />
      </div>
    </>
  );
}
