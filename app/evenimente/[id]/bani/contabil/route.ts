import ExcelJS from "exceljs";
import { currentUser } from "@/server/session";
import { getDb } from "@/server/db";
import { getEvent } from "@/server/events";
import { computeDeclarations } from "@/server/calc/declaratii";
import { deadlineFor } from "@/server/calc/termene";
import { withholdings } from "@/server/calc/artisti-straini";
import { budgetOf } from "@/server/calc/buget";
import { today } from "@/server/legal/rules";

// Pachetul pentru contabil: tot ce are nevoie ca să înregistreze evenimentul, într-un singur Excel, din aceleași date ca
// paginile (doar rapoartele confirmate). Fiecare foaie e un tabel simplu, ușor de copiat în programul de contabilitate.

type Row = (string | number | null)[];

function add(wb: ExcelJS.Workbook, title: string, header: string[], rows: Row[], money: number[] = []) {
  const ws = wb.addWorksheet(title);
  const h = ws.addRow(header);
  h.font = { bold: true };
  h.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFEDE8F5" } };
  for (const r of rows) ws.addRow(r);
  ws.columns.forEach((c, i) => { c.width = Math.min(48, Math.max(12, header[i].length + 4)); if (money.includes(i)) c.numFmt = "#,##0.00"; });
  ws.views = [{ state: "frozen", ySplit: 1 }];
}

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!(await currentUser())) return new Response("Neautorizat", { status: 401 });
  const { id } = await params;
  const e = getEvent(id);
  if (!e) return new Response("Evenimentul nu există", { status: 404 });
  const db = getDb();
  const now = today();
  const wb = new ExcelJS.Workbook();
  wb.creator = "HubStage";

  const sales = db.prepare(
    `SELECT p.name platforma, substr(l.sold_on, 1, 7) luna, l.currency moneda, SUM(l.tickets) bilete, SUM(l.gross) brut, SUM(COALESCE(l.commission, 0)) comision
     FROM sales_lines l JOIN sales_reports r ON r.id = l.report_id AND r.status = 'confirmat' JOIN platforms p ON p.id = l.platform_id
     WHERE l.event_id = ? GROUP BY p.name, luna, l.currency ORDER BY luna, p.name`,
  ).all(id) as { platforma: string; luna: string | null; moneda: string; bilete: number; brut: number; comision: number }[];
  add(wb, "Vânzări", ["Luna", "Platforma", "Bilete", "Încasat brut", "Comision reținut", "Net de la platformă", "Moneda"],
    sales.map((s) => [s.luna, s.platforma, s.bilete, s.brut, s.comision, s.brut - s.comision, s.moneda]), [3, 4, 5]);

  const pay = db.prepare(
    `SELECT p.name platforma, y.reference, y.period, y.due_on, y.received_on, y.amount, y.currency FROM payouts y JOIN platforms p ON p.id = y.platform_id
     WHERE y.event_id = ? ORDER BY COALESCE(y.received_on, y.due_on)`,
  ).all(id) as { platforma: string; reference: string | null; period: string | null; due_on: string | null; received_on: string | null; amount: number; currency: string }[];
  add(wb, "Viramente", ["Platforma", "Referință", "Perioada", "Scadent", "Primit la", "Sumă", "Moneda", "Stare"],
    pay.map((p) => [p.platforma, p.reference, p.period, p.due_on, p.received_on, p.amount, p.currency, p.received_on ? "primit" : p.due_on && p.due_on < now ? "întârziat" : "programat"]), [5]);

  const rep = computeDeclarations(id, now);
  add(wb, "Declarații", ["Declarația", "Instituția", "Sumă (lei)", "Termen", "Temei legal", "Observații"],
    rep.lines.filter((l) => !l.ok || l.amount > 0).map((l) => {
      const d = deadlineFor(l.id, e, now);
      return [l.label, l.authority, l.ok ? Math.round(l.amount * 100) / 100 : null, d.ok ? d.date : null,
        l.ok ? `${l.from.sourceTitle}${l.from.sourceRef ? `, ${l.from.sourceRef}` : ""}` : null, l.ok ? null : "în pregătire: suma se completează din sursa oficială"];
    }), [2]);

  const wh = withholdings(e, now);
  if (wh.length) add(wb, "Artiști străini", ["Artist", "Țara", "Forma", "Onorariu", "Moneda", "Cota (%)", "Impozit reținut (lei)", "Termen D100", "Lipsește"],
    wh.map((w) => [w.eng.name, w.eng.country, w.eng.kind === "firma" ? "firmă" : "persoană fizică", w.eng.fee, w.eng.currency, w.rate ?? null, w.tax ?? null, w.due, w.missing.join("; ") || null]), [3, 6]);

  const b = budgetOf(e);
  if (b.costuri.length || b.venituri.length) add(wb, "Costuri și venituri", ["Tip", "Categorie", "Ce", "Sumă (lei)", "Stare"],
    [...b.venituri.map((v) => ["venit", "", v.nume, v.suma, v.incasat ? "încasat" : "de încasat"] as Row),
     ...b.costuri.map((c) => ["cost", c.categorie, c.nume, c.suma, c.platit ? "plătit" : "de plătit"] as Row)], [3]);

  const buf = Buffer.from(await wb.xlsx.writeBuffer());
  const name = `${e.name} - pachet contabil ${now}.xlsx`;
  return new Response(new Uint8Array(buf), {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename*=UTF-8''${encodeURIComponent(name)}`, "Cache-Control": "private, no-store",
    },
  });
}
