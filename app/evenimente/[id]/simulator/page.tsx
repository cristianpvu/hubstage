import "../../../styles/pages/simulator.css";
import { Header } from "@/components/Header";
import { requireEvent, pill } from "@/server/events";
import { ticketRates } from "@/server/calc/bilet";
import { eventCurrency, metaOf } from "@/server/calc/sales";
import { rateOn } from "@/server/fx";
import { today } from "@/server/legal/rules";
import { Sim } from "./Sim";

export const dynamic = "force-dynamic";

export default async function Simulator({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const event = await requireEvent(id);
  const meta = metaOf(event);
  const R = ticketRates(undefined, event.kind);
  // Moneda evenimentului: sumele fixe pe bilet (în lei, din lege) se arată în ea la cursul BNR de azi.
  const cur = eventCurrency(event);
  const rate = rateOn(cur, today());
  const ronPerUnit = rate.ok ? rate.ron : null;
  const gaps = [...(R.vat == null ? ["TVA"] : []), ...R.rates.filter((r) => r.gap).map((r) => r.label)];
  const cats = meta.categories ?? [];
  const seats = cats.reduce((a, c) => a + c.capacity, 0);
  const avg = seats ? cats.reduce((a, c) => a + c.price * c.capacity, 0) / seats : 220 / (ronPerUnit ?? 1);
  const contracts = Object.values(meta.contracts ?? {});
  const com = contracts.length ? contracts.reduce((a, c) => a + c.procent, 0) / contracts.length : 6;
  return (
    <>
      <Header event={pill(event)} active="simulator" />
      <div className="pg-simulator">
        <Sim
          rates={{ vat: R.vat, rates: R.rates.map(({ id, label, pct, perTicket, mode }) => ({ id, label, pct, perTicket: perTicket == null || cur === "RON" ? perTicket : ronPerUnit ? perTicket / ronPerUnit : null, mode })) }}
          defaults={{ price: cur === "RON" ? Math.round(avg / 10) * 10 : Math.round(avg), capacity: event.capacity ?? 1000, commission: Math.round(com * 2) / 2 }}
          gaps={[...gaps, ...(cur !== "RON" && !ronPerUnit ? [`cursul BNR pentru ${cur}`] : [])]}
          currency={cur}
          ronPerUnit={ronPerUnit ?? 1}
        />
      </div>
    </>
  );
}
