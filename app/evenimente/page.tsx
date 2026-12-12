import Link from "next/link";
import { Header } from "@/components/Header";
import { listEvents, shortDate } from "@/server/events";
import { platformTotals } from "@/server/calc/declaratii";
import { lei } from "@/components/format";

export const dynamic = "force-dynamic";

export default function Evenimente() {
  const events = listEvents();
  return (
    <>
      <Header active="evenimente" />
      <div className="wrap">
        <div className="ph">
          <div>
            <h1>Evenimente</h1>
            <p>{events.length} evenimente. Alege unul ca să vezi vânzările, declarațiile și avizele lui.</p>
          </div>
        </div>
        <div className="rows" style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill,minmax(280px,1fr))", gap: 16 }}>
          {events.map((e) => {
            const pl = platformTotals(e.id);
            const sold = pl.reduce((a, p) => a + p.tickets, 0);
            const gross = pl.reduce((a, p) => a + p.gross, 0);
            return (
              <Link key={e.id} href={`/evenimente/${e.id}/tablou`} className="panel" style={{ borderTop: `4px solid ${e.accent}` }}>
                <h3>{e.name}</h3>
                <p className="s">{[e.venue, e.city, shortDate(e.starts_at)].filter(Boolean).join(" · ")}</p>
                <div className="kv"><span>Bilete vândute</span><b>{lei(sold)}{e.capacity ? ` / ${lei(e.capacity)}` : ""}</b></div>
                <div className="kv"><span>Încasat brut</span><b>{lei(gross)} lei</b></div>
                <div className="kv"><span>Platforme</span><b>{pl.length || "niciun raport încă"}</b></div>
              </Link>
            );
          })}
        </div>
      </div>
    </>
  );
}
