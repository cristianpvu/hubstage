// Generează rapoartele de test din data/samples/: câte unul pentru fiecare platformă, în formatul ei obișnuit.
// Toate sunt pentru Best of Vienna, 13–14 decembrie 2026 (după vânzările demo, care se opresc pe 12).
// Conțin intenționat cazurile pe care trebuie să le prindă verificarea:
//   - Entertix reține 7,2% comision, deși contractul spune 6%;
//   - Roticket are categoria ambiguă „LOJA/BALC” (nu există în eveniment; probabil „Balcon”).
//
//   npm run samples   (are nevoie de Google Chrome pentru PDF și captură)

import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync, rmSync } from "node:fs";
import path from "node:path";
import ExcelJS from "exceljs";

const OUT = path.resolve("data/samples");
const CHROME = process.env.CHROME || "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
mkdirSync(OUT, { recursive: true });

type Row = { cat: string; price: number; qty: number };
const money = (n: number) => n.toLocaleString("ro-RO", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const sum = (rows: Row[]) => rows.reduce((a, r) => ({ qty: a.qty + r.qty, gross: a.gross + r.qty * r.price }), { qty: 0, gross: 0 });

function chrome(args: string[]) {
  execFileSync(CHROME, ["--headless=new", "--disable-gpu", "--no-pdf-header-footer", ...args], { stdio: "ignore" });
}

// ── iaBilet: PDF „Raport de vânzări pe eveniment” ──
const ia: Row[] = [
  { cat: "Cat. 1", price: 390, qty: 18 }, { cat: "Cat. 2", price: 290, qty: 31 },
  { cat: "Cat. 3", price: 200, qty: 44 }, { cat: "Balcon", price: 150, qty: 22 },
];
{
  const t = sum(ia), com = Math.round(t.gross * 0.055 * 100) / 100;
  const html = `<!doctype html><meta charset="utf-8"><style>
    body{font:13px Helvetica,Arial;margin:40px;color:#111} h1{font-size:20px;margin:0} .m{color:#666;margin:4px 0 20px}
    table{border-collapse:collapse;width:100%} th,td{border-bottom:1px solid #ddd;padding:7px;text-align:right} th:first-child,td:first-child{text-align:left}
    tfoot td{font-weight:bold;border-top:2px solid #111} .logo{color:#e4002b;font-weight:bold;font-size:22px;float:right}</style>
    <div class="logo">iaBilet</div><h1>Raport de vânzări pe eveniment</h1>
    <div class="m">Eveniment: <b>BEST OF VIENNA</b> · Sala Palatului, București · 16.12.2026 19:30<br>
    Perioada: 13.12.2026 – 14.12.2026 · Organizator: Demo Events SRL · Generat: 15.12.2026 08:02</div>
    <table><thead><tr><th>Categorie</th><th>Preț (lei)</th><th>Bilete</th><th>Valoare (lei)</th></tr></thead><tbody>
    ${ia.map((r) => `<tr><td>${r.cat}</td><td>${money(r.price)}</td><td>${r.qty}</td><td>${money(r.qty * r.price)}</td></tr>`).join("")}
    </tbody><tfoot><tr><td>Total</td><td></td><td>${t.qty}</td><td>${money(t.gross)}</td></tr></tfoot></table>
    <p>Comision iaBilet (5,50%): <b>${money(com)} lei</b> · De virat organizatorului: <b>${money(t.gross - com)} lei</b></p>`;
  const tmp = path.join(OUT, "_ia.html");
  writeFileSync(tmp, html);
  chrome([`--print-to-pdf=${path.join(OUT, "iabilet-best-of-vienna-13-14dec.pdf")}`, `file://${tmp}`]);
  rmSync(tmp);
}

// ── Eventim: XLSX exportat din contul de promoter ──
const ev: Row[] = [
  { cat: "Kategorie 1 / Cat. 1", price: 390, qty: 12 }, { cat: "Kategorie 2 / Cat. 2", price: 290, qty: 20 },
  { cat: "Kategorie 3 / Cat. 3", price: 200, qty: 26 }, { cat: "Balkon / Balcon", price: 150, qty: 9 },
];
{
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("Verkauf");
  ws.addRow(["EVENTIM Romania · Sales report"]);
  ws.addRow(["Veranstaltung / Event", "Best of Vienna - Johann Strauss Ensemble", "", "Datum", "16.12.2026"]);
  ws.addRow(["Zeitraum / Period", "13.12.2026 - 14.12.2026"]);
  ws.addRow([]);
  ws.addRow(["Preiskategorie", "Preis RON", "Tickets", "Umsatz RON", "Gebühr 6,5%", "Netto RON"]);
  for (const r of ev) { const g = r.qty * r.price, f = Math.round(g * 0.065 * 100) / 100; ws.addRow([r.cat, r.price, r.qty, g, f, g - f]); }
  const t = sum(ev), f = Math.round(t.gross * 0.065 * 100) / 100;
  ws.addRow(["Summe / Total", "", t.qty, t.gross, f, t.gross - f]);
  await wb.xlsx.writeFile(path.join(OUT, "eventim-best-of-vienna-13-14dec.xlsx"));
}

// ── Entertix: CSV (cu comisionul reținut greșit: 7,2% în loc de 6%) ──
const en: Row[] = [
  { cat: "CAT I", price: 390, qty: 7 }, { cat: "CAT II", price: 290, qty: 11 },
  { cat: "CAT III", price: 200, qty: 15 }, { cat: "BALCON", price: 150, qty: 6 },
];
{
  const lines = ["data;eveniment;categorie;pret_unitar;nr_bilete;valoare_bruta;comision_retinut;valoare_neta"];
  for (const [i, r] of en.entries()) {
    const g = r.qty * r.price, c = Math.round(g * 0.072 * 100) / 100;
    lines.push([i % 2 ? "14.12.2026" : "13.12.2026", "BEST OF VIENNA - SALA PALATULUI", r.cat, r.price.toFixed(2), r.qty, g.toFixed(2), c.toFixed(2), (g - c).toFixed(2)].join(";"));
  }
  writeFileSync(path.join(OUT, "entertix-best-of-vienna-13-14dec.csv"), lines.join("\n") + "\n");
}

// ── Roticket: captură din panoul de organizator (categoria ambiguă „LOJA/BALC”) ──
const ro: Row[] = [{ cat: "CAT 2", price: 290, qty: 5 }, { cat: "CAT 3", price: 200, qty: 9 }, { cat: "LOJA/BALC", price: 150, qty: 4 }];
{
  const t = sum(ro), com = Math.round(t.gross * 0.06 * 100) / 100;
  const html = `<!doctype html><meta charset="utf-8"><style>
    body{font:14px -apple-system,Segoe UI,Arial;margin:0;background:#f4f6f8;color:#1d2733}
    .bar{background:#0f9d76;color:#fff;padding:14px 22px;font-weight:600} .c{background:#fff;margin:22px;border-radius:8px;padding:20px;box-shadow:0 1px 3px #0002}
    table{width:100%;border-collapse:collapse} th{color:#6b7785;font-weight:500;text-align:left;font-size:12px;text-transform:uppercase}
    td,th{padding:9px 6px;border-bottom:1px solid #eef1f4} .r{text-align:right} .tot td{font-weight:700}</style>
    <div class="bar">roticket · Panou organizator</div><div class="c">
    <div style="color:#6b7785">Raport vânzări · 13.12 – 14.12.2026</div>
    <h2 style="margin:6px 0 16px">Best of Vienna · Sala Palatului</h2>
    <table><tr><th>Categorie</th><th class="r">Preț</th><th class="r">Vândute</th><th class="r">Încasat</th></tr>
    ${ro.map((r) => `<tr><td>${r.cat}</td><td class="r">${r.price} lei</td><td class="r">${r.qty}</td><td class="r">${money(r.qty * r.price)} lei</td></tr>`).join("")}
    <tr class="tot"><td>Total</td><td></td><td class="r">${t.qty}</td><td class="r">${money(t.gross)} lei</td></tr></table>
    <p style="color:#6b7785">Comision Roticket 6%: ${money(com)} lei</p></div>`;
  const tmp = path.join(OUT, "_ro.html");
  writeFileSync(tmp, html);
  chrome([`--screenshot=${path.join(OUT, "roticket-best-of-vienna-13-14dec.png")}`, "--window-size=820,520", "--hide-scrollbars", `file://${tmp}`]);
  rmSync(tmp);
}

console.log(`Rapoarte de test în ${path.relative(process.cwd(), OUT)}/`);
