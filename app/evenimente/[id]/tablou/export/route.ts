import { currentUser } from "@/server/session";
import { ownEvent } from "@/server/events";
import { exportLines } from "@/server/calc/insights";
import { t } from "@/i18n";

// Toate vânzările confirmate ale evenimentului, de pe toate canalele, într-un CSV care se deschide direct în Excel.
const cell = (v: unknown) => { const s = v == null ? "" : String(v); return /[;"\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
const n = (v: number | null) => (v == null ? "" : String(Math.round(v * 100) / 100).replace(".", ","));

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!(await currentUser())) return new Response(t("neautentificat", "not signed in"), { status: 401 });
  const { id } = await params;
  if (!await ownEvent(id)) return new Response(t("nu există", "not found"), { status: 404 });
  const rows = exportLines(id).map((r) => [r.sold_on, r.platform, r.category, n(r.unit_price), r.tickets, n(r.gross), n(r.commission), n(r.gross - (r.commission ?? 0)), r.currency, r.received_at?.slice(0, 10)].map(cell).join(";"));
  const head = t("Data;Canal;Categorie;Preț;Bilete;Brut;Comision;Net;Moneda;Raport primit", "Date;Channel;Category;Price;Tickets;Gross;Commission;Net;Currency;Report received");
  const csv = [head, ...rows].join("\r\n");
  return new Response(`﻿${csv}`, { headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="${t("vanzari", "sales")}-${id}.csv"` } });
}
