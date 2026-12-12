import "../../styles/pages/eveniment-nou.css";
import { Header } from "@/components/Header";
import { allPlatforms } from "@/server/calc/sales";
import { NewEventForm } from "./NewEventForm";

export const dynamic = "force-dynamic";

export default function EvenimentNou() {
  const platforms = allPlatforms().map(({ id, name }) => ({ id, name }));
  return (
    <>
      <Header summary={{ title: "Eveniment nou", meta: "ciornă" }} />
      <div className="wrap pg-eveniment-nou">
        <div className="ph"><div><h1>Eveniment nou</h1><p>Încarcă afișul. Din el luăm culorile evenimentului; tu completezi detaliile.</p></div></div>
        <NewEventForm platforms={platforms} />
      </div>
    </>
  );
}
