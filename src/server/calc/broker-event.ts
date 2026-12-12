import type { EventRow } from "../events.ts";
import { pace } from "./insights.ts";
import { metaOf } from "./sales.ts";
import type { SaleScenario } from "./broker.ts";

// Pe ce vânzări comparăm ofertele: prognoza evenimentului (aceeași ca în Tablou); fără vânzări încă, sala plină în
// proporție de 80% la prețul mediu al categoriilor. Ipotezele se afișează lângă tabel.
export function brokerScenario(e: EventRow, now: string, rate: number): SaleScenario & { basis: string } {
  const p = pace(e, now);
  const days = Math.max(1, Math.round((Date.parse(e.starts_at.slice(0, 10)) - Date.parse(now)) / 86400000));
  if (p.sold > 0 && p.avgPrice > 0) {
    const tickets = Math.max(p.sold, Math.round(p.projected));
    const sellDays = Math.max(days, p.points.length);
    return { gross: tickets * p.avgPrice, tickets, avgPrice: p.avgPrice, sellDays, rate, basis: `prognoza evenimentului: ${Math.round(tickets).toLocaleString("ro-RO")} bilete la ${Math.round(p.avgPrice)} lei în medie` };
  }
  const cats = metaOf(e).categories ?? [];
  const seats = cats.reduce((a, c) => a + c.capacity, 0) || e.capacity || 1000;
  const avg = cats.length && seats ? cats.reduce((a, c) => a + c.price * c.capacity, 0) / seats : 100;
  const tickets = Math.round(seats * 0.8);
  return { gross: tickets * avg, tickets, avgPrice: avg, sellDays: days, rate, basis: `ipoteză: 80% din ${seats.toLocaleString("ro-RO")} locuri la ${Math.round(avg)} lei în medie (încă nu sunt vânzări)` };
}
