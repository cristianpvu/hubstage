import { readFile } from "node:fs/promises";
import path from "node:path";
import ExcelJS from "exceljs";
import { currentUser } from "@/server/session";
import { getDb, json } from "@/server/db";
import { ownEvent } from "@/server/events";
import { decont } from "@/server/calc/decont";
import { rateLabel } from "@/server/fx";
import { t } from "@/i18n";
import { periodText } from "@/components/format";

const TYPES: Record<string, string> = {
  pdf: "application/pdf", xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", xls: "application/vnd.ms-excel",
  csv: "text/csv", png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", webp: "image/webp", heic: "image/heic",
};
const XLSX = TYPES.xlsx;

function file(body: BodyInit, name: string, type: string) {
  return new Response(body, {
    headers: { "Content-Type": type, "Content-Disposition": `attachment; filename*=UTF-8''${encodeURIComponent(name)}`, "Cache-Control": "private, no-store" },
  });
}

async function sheet(title: string, header: string[], rows: (string | number | null)[][]) {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet(title);
  ws.addRow(header).font = { bold: true };
  for (const r of rows) ws.addRow(r);
  ws.columns.forEach((c) => { c.width = 18; });
  return Buffer.from(await wb.xlsx.writeBuffer());
}

/** Dovezile reclamației: raportul platformei (originalul, sau rândurile lui) și calculul diferenței față de contract. */
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!(await currentUser())) return new Response(t("Neautorizat", "Unauthorized"), { status: 401 });
  const { id } = await params;
  const event = await ownEvent(id);
  if (!event) return new Response(t("Evenimentul nu există", "Event not found"), { status: 404 });
  const url = new URL(req.url);

  const reportId = Number(url.searchParams.get("raport"));
  if (reportId) {
    const r = getDb().prepare("SELECT file_path, extraction FROM sales_reports WHERE id = ? AND event_id = ?").get(reportId, id) as { file_path: string | null; extraction: string | null } | undefined;
    if (!r) return new Response(t("Raportul nu există", "Report not found"), { status: 404 });
    const name = r.file_path ?? `${t("raport", "report")}-${reportId}`;
    const stored = json<{ stored?: string }>(r.extraction, {}).stored;
    if (stored) {
      const dir = path.join(process.cwd(), "data", "uploads", id.replace(/[^a-z0-9-]/gi, ""));
      const full = path.join(dir, path.basename(stored));
      try {
        return file(new Uint8Array(await readFile(full)), name, TYPES[name.split(".").pop()?.toLowerCase() ?? ""] ?? "application/octet-stream");
      } catch { /* originalul lipsește: trimitem rândurile citite din el */ }
    }
    const lines = getDb().prepare("SELECT sold_on, category, unit_price, tickets, gross, commission, currency FROM sales_lines WHERE report_id = ? ORDER BY sold_on, category").all(reportId) as
      { sold_on: string | null; category: string | null; unit_price: number | null; tickets: number; gross: number; commission: number | null; currency: string }[];
    const buf = await sheet(t("Raport", "Report"), [t("Data", "Date"), t("Categorie", "Category"), t("Preț bilet", "Ticket price"), t("Bilete", "Tickets"), t("Valoare brută", "Gross value"), t("Comision reținut", "Commission withheld"), t("Moneda", "Currency")],
      lines.map((l) => [l.sold_on, l.category, l.unit_price, l.tickets, l.gross, l.commission, l.currency]));
    return file(new Uint8Array(buf), `${name.replace(/\.[^.]+$/, "")}.xlsx`, XLSX);
  }

  const pid = url.searchParams.get("calcul");
  if (pid) {
    const d = decont(event);
    const pl = d.platforms.find((p) => p.platformId === pid);
    if (!pl?.contract) return new Response(t("Platforma nu are contract", "The platform has no contract"), { status: 404 });
    const rows = d.payouts.filter((p) => p.platformId === pid).map((p) => [
      p.receivedOn ?? p.dueOn, p.reference, p.period ? periodText(p.period) : null, p.gross, p.retained, pl.contract!.procent, p.expected, p.received, p.diff, p.currency,
      p.rates.map(rateLabel).join("; ") || null,
    ]);
    rows.push([t("Total", "Total"), null, null, pl.gross, pl.retained, pl.contract.procent, pl.expected, pl.received, pl.diff, pl.currency, null]);
    const buf = await sheet(t("Calcul", "Calculation"), [t("Data", "Date"), t("Referință", "Reference"), t("Perioadă", "Period"), t("Brut", "Gross"), t("Comision reținut", "Commission withheld"), t("Comision contract (%)", "Contract commission (%)"), t("Așteptat", "Expected"), t("Primit", "Received"), t("Diferență", "Difference"), t("Moneda", "Currency"), t("Curs folosit", "Rate used")], rows);
    return file(new Uint8Array(buf), `${t("calcul-diferenta", "difference-calculation")}-${pid}-${id}.xlsx`, XLSX);
  }

  return new Response(t("Cerere necunoscută", "Unknown request"), { status: 400 });
}
