import { readFile } from "node:fs/promises";
import path from "node:path";
import ExcelJS from "exceljs";
import { currentUser } from "@/server/session";
import { getDb, json } from "@/server/db";
import { getEvent } from "@/server/events";
import { decont } from "@/server/calc/decont";
import { rateLabel } from "@/server/fx";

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
  if (!(await currentUser())) return new Response("Neautorizat", { status: 401 });
  const { id } = await params;
  const event = getEvent(id);
  if (!event) return new Response("Evenimentul nu există", { status: 404 });
  const url = new URL(req.url);

  const reportId = Number(url.searchParams.get("raport"));
  if (reportId) {
    const r = getDb().prepare("SELECT file_path, extraction FROM sales_reports WHERE id = ? AND event_id = ?").get(reportId, id) as { file_path: string | null; extraction: string | null } | undefined;
    if (!r) return new Response("Raportul nu există", { status: 404 });
    const name = r.file_path ?? `raport-${reportId}`;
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
    const buf = await sheet("Raport", ["Data", "Categorie", "Preț bilet", "Bilete", "Valoare brută", "Comision reținut", "Moneda"],
      lines.map((l) => [l.sold_on, l.category, l.unit_price, l.tickets, l.gross, l.commission, l.currency]));
    return file(new Uint8Array(buf), `${name.replace(/\.[^.]+$/, "")}.xlsx`, XLSX);
  }

  const pid = url.searchParams.get("calcul");
  if (pid) {
    const d = decont(event);
    const pl = d.platforms.find((p) => p.platformId === pid);
    if (!pl?.contract) return new Response("Platforma nu are contract", { status: 404 });
    const rows = d.payouts.filter((p) => p.platformId === pid).map((p) => [
      p.receivedOn ?? p.dueOn, p.reference, p.period, p.gross, p.retained, pl.contract!.procent, p.expected, p.received, p.diff, p.currency,
      p.rates.map(rateLabel).join("; ") || null,
    ]);
    rows.push(["Total", null, null, pl.gross, pl.retained, pl.contract.procent, pl.expected, pl.received, pl.diff, pl.currency, null]);
    const buf = await sheet("Calcul", ["Data", "Referință", "Perioadă", "Brut", "Comision reținut", "Comision contract (%)", "Așteptat", "Primit", "Diferență", "Moneda", "Curs folosit"], rows);
    return file(new Uint8Array(buf), `calcul-diferenta-${pid}-${id}.xlsx`, XLSX);
  }

  return new Response("Cerere necunoscută", { status: 400 });
}
