import "../../../styles/pages/simulator.css";
import { Header } from "@/components/Header";
import { requireEvent, pill } from "@/server/events";
import { ticketRates } from "@/server/calc/bilet";
import { metaOf } from "@/server/calc/sales";
import { Sim } from "./Sim";

export const dynamic = "force-dynamic";

export default async function Simulator({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const event = await requireEvent(id);
  const meta = metaOf(event);
  const R = ticketRates(undefined, event.kind);
  const gaps = [...(R.vat == null ? ["TVA"] : []), ...R.rates.filter((r) => r.gap).map((r) => r.label)];
  const cats = meta.categories ?? [];
  const seats = cats.reduce((a, c) => a + c.capacity, 0);
  const avg = seats ? cats.reduce((a, c) => a + c.price * c.capacity, 0) / seats : 220;
  const contracts = Object.values(meta.contracts ?? {});
  const com = contracts.length ? contracts.reduce((a, c) => a + c.procent, 0) / contracts.length : 6;
  return (
    <>
      <Header event={pill(event)} active="simulator" />
      <div className="pg-simulator">
        <Sim
          rates={{ vat: R.vat, rates: R.rates.map(({ id, label, pct, perTicket, mode }) => ({ id, label, pct, perTicket, mode })) }}
          defaults={{ price: Math.round(avg / 10) * 10, capacity: event.capacity ?? 1000, commission: Math.round(com * 2) / 2 }}
          gaps={gaps}
          rulesHref={`/evenimente/${event.id}/surse`}
        />
      </div>
    </>
  );
}
