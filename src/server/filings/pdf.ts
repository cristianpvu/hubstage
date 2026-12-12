import { readFileSync } from "node:fs";
import path from "node:path";
import { PDFDocument, rgb, type PDFFont, type PDFPage } from "pdf-lib";
import fontkit from "@pdf-lib/fontkit";

// Documente PDF simple și curate (declarații, rapoarte, cereri), cu diacritice (font DejaVu încorporat).
// Conținutul vine gata calculat; aici e doar așezarea în pagină.

export type DocSection = {
  heading?: string;
  rows?: [string, string][];          // etichetă → valoare
  table?: { head: string[]; rows: string[][]; widths?: number[] };
  paragraphs?: string[];
  small?: string[];                   // note de subsol (proveniența cifrelor)
};
export type DocSpec = { title: string; subtitle?: string; sections: DocSection[]; signature?: { label: string; name: string } };

const FONT_DIR = path.resolve("node_modules/dejavu-fonts-ttf/ttf");
const A4: [number, number] = [595.28, 841.89];
const M = 50;

export async function renderDoc(spec: DocSpec): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  pdf.registerFontkit(fontkit);
  const reg = await pdf.embedFont(readFileSync(path.join(FONT_DIR, "DejaVuSans.ttf")), { subset: true });
  const bold = await pdf.embedFont(readFileSync(path.join(FONT_DIR, "DejaVuSans-Bold.ttf")), { subset: true });
  pdf.setTitle(spec.title);
  pdf.setProducer("HubStage");

  let page = pdf.addPage(A4);
  let y = A4[1] - M;
  const width = A4[0] - 2 * M;
  const ensure = (h: number) => { if (y - h < M) { page = pdf.addPage(A4); y = A4[1] - M; } };
  const text = (s: string, x: number, size: number, font: PDFFont, color = rgb(0.1, 0.1, 0.12)) => page.drawText(s, { x, y, size, font, color });
  const wrap = (s: string, font: PDFFont, size: number, max: number): string[] => {
    const out: string[] = [];
    for (const para of s.split("\n")) {
      let line = "";
      for (const w of para.split(/\s+/)) {
        const t = line ? `${line} ${w}` : w;
        if (font.widthOfTextAtSize(t, size) > max && line) { out.push(line); line = w; } else line = t;
      }
      out.push(line);
    }
    return out;
  };
  const block = (s: string, font: PDFFont, size: number, x = M, max = width, gap = 3) => {
    for (const l of wrap(s, font, size, max)) { ensure(size + gap); text(l, x, size, font); y -= size + gap; }
  };

  block(spec.title, bold, 16);
  if (spec.subtitle) { y -= 2; block(spec.subtitle, reg, 9.5); }
  y -= 10;
  page.drawLine({ start: { x: M, y }, end: { x: A4[0] - M, y }, thickness: 0.6, color: rgb(0.75, 0.75, 0.78) });
  y -= 16;

  for (const s of spec.sections) {
    if (s.heading) { ensure(30); block(s.heading, bold, 11); y -= 4; }
    for (const [k, v] of s.rows ?? []) {
      const lines = wrap(v, reg, 9.5, width - 190);
      ensure(lines.length * 13);
      text(k, M, 9.5, reg, rgb(0.4, 0.4, 0.45));
      for (const l of lines) { text(l, M + 190, 9.5, reg); y -= 13; }
    }
    if (s.table) drawTable(s.table);
    for (const p of s.paragraphs ?? []) { block(p, reg, 9.5); y -= 4; }
    for (const p of s.small ?? []) { block(p, reg, 7.5, M, width, 2); y -= 2; }
    y -= 10;
  }

  if (spec.signature) {
    ensure(70);
    y -= 20;
    text(spec.signature.label, M, 9.5, reg, rgb(0.4, 0.4, 0.45)); y -= 14;
    text(spec.signature.name, M, 10, bold); y -= 30;
    page.drawLine({ start: { x: M, y }, end: { x: M + 200, y }, thickness: 0.5, color: rgb(0.6, 0.6, 0.6) });
    y -= 12;
    text("semnătura (olografă sau electronică calificată)", M, 7.5, reg, rgb(0.5, 0.5, 0.55));
  }
  return pdf.save();

  function drawTable(t: NonNullable<DocSection["table"]>) {
    const n = t.head.length;
    const ws = t.widths ?? Array(n).fill(width / n);
    const row = (cells: string[], font: PDFFont, shade: boolean) => {
      const lines = cells.map((c, i) => wrap(c, font, 8.5, ws[i] - 8));
      const h = Math.max(...lines.map((l) => l.length)) * 11 + 6;
      ensure(h);
      if (shade) page.drawRectangle({ x: M, y: y - h + 9, width, height: h, color: rgb(0.95, 0.95, 0.97) });
      let x = M;
      lines.forEach((ls, i) => {
        let yy = y;
        for (const l of ls) {
          const right = i > 0 && /^[\d.,\s%−-]+(lei)?$/.test(cells[i]);
          const w = font.widthOfTextAtSize(l, 8.5);
          (page as PDFPage).drawText(l, { x: right ? x + ws[i] - 4 - w : x + 4, y: yy, size: 8.5, font, color: rgb(0.1, 0.1, 0.12) });
          yy -= 11;
        }
        x += ws[i];
      });
      y -= h;
    };
    row(t.head, bold, true);
    t.rows.forEach((r) => row(r, reg, false));
    y -= 6;
  }
}
