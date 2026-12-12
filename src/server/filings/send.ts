import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import nodemailer from "nodemailer";
import { getDb, json } from "../db.ts";
import { filingDir, type FilingDoc, type FilingRow } from "./plan.ts";
import { demoMode, demoRef } from "../demo-mode.ts";
import { PDFDocument, rgb } from "pdf-lib";
import fontkit from "@pdf-lib/fontkit";
import { renderDoc } from "./pdf.ts";

// Trimiterea unei depuneri, după aprobarea organizatorului. Reguli:
//   - doar depunerile „pregatit” (fără nimic lipsă) se pot aproba și trimite;
//   - destinatarul e cel verificat pe pagina oficială (sau contabilul firmei), niciodată scris de mână aici;
//   - răspunsurile instituției vin la organizator (Reply-To), iar o copie ajunge la el (CC);
//   - fără serviciu de email configurat (SMTP_URL), depunerea rămâne „aprobat”, cu documentele gata de descărcat.
// Plățile nu pleacă de aici: pentru canalul „plata” pregătim doar instrucțiunile (suma, beneficiarul, referința).

export function smtpConfigured(): boolean {
  return Boolean(process.env.SMTP_URL && process.env.MAIL_FROM);
}

export async function approveAndSend(filingId: number, user: { id: number; email: string; name: string }): Promise<{ ok: boolean; status: string; message: string }> {
  const db = getDb();
  const f = db.prepare("SELECT * FROM filings WHERE id = ?").get(filingId) as FilingRow | undefined;
  if (!f) return { ok: false, status: "eroare", message: "depunerea nu există" };
  const missing = json<string[]>(f.missing, []);
  if (missing.length) return { ok: false, status: f.status, message: `lipsește: ${missing.join("; ")}` };
  if (!["pregatit", "aprobat", "eroare"].includes(f.status)) return { ok: false, status: f.status, message: `starea „${f.status}” nu permite trimiterea` };

  db.prepare("UPDATE filings SET status = 'aprobat', approved_by = ?, approved_at = datetime('now'), error = NULL, updated_at = datetime('now') WHERE id = ?").run(user.email, filingId);
  if (f.channel === "plata") return { ok: true, status: "aprobat", message: "Aprobat. Alege banca pentru plată." };
  if (!f.recipient) return { ok: false, status: "aprobat", message: "nu există destinatar verificat" };
  if (demoMode()) return simulateSend(f, user);
  if (!smtpConfigured()) return { ok: true, status: "aprobat", message: "Aprobat. Serviciul de email nu e configurat încă (SMTP_URL, MAIL_FROM): documentele sunt gata de descărcat." };

  const docs = json<FilingDoc[]>(f.documents, []);
  try {
    const transport = nodemailer.createTransport(process.env.SMTP_URL!);
    const info = await transport.sendMail({
      from: process.env.MAIL_FROM,
      to: f.recipient,
      cc: user.email,
      replyTo: user.email,
      subject: f.subject ?? "Depunere",
      text: f.body ?? "",
      attachments: docs.map((d) => ({ filename: d.fisier, content: readFileSync(path.join(filingDir(f.event_id), d.fisier)) })),
      headers: { "X-HubStage-Filing": String(f.id) },
    });
    db.prepare("UPDATE filings SET status = 'trimis', sent_at = datetime('now'), message_id = ?, updated_at = datetime('now') WHERE id = ?").run(info.messageId, filingId);
    return { ok: true, status: "trimis", message: `Trimis la ${f.recipient} (copie la ${user.email}).` };
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    db.prepare("UPDATE filings SET status = 'eroare', error = ?, updated_at = datetime('now') WHERE id = ?").run(msg, filingId);
    return { ok: false, status: "eroare", message: `Trimiterea a eșuat: ${msg}` };
  }
}

/**
 * Un document al organizatorului (scenariul ISU, planul) sau varianta semnată a unui document generat.
 * Documentul semnat îl înlocuiește pe cel generat la trimitere.
 */
export function attachUpload(filingId: number, name: string, file: { filename: string; data: Buffer }, replaces?: string) {
  const db = getDb();
  const f = db.prepare("SELECT * FROM filings WHERE id = ?").get(filingId) as FilingRow | undefined;
  if (!f) throw new Error("depunerea nu există");
  if (!/\.pdf$/i.test(file.filename)) throw new Error("documentele se depun în PDF");
  if (file.data.length > 50 * 1024 * 1024) throw new Error("fișierul depășește 50 MB (limita ISU)");
  const fisier = `incarcat-${Date.now()}-${path.basename(file.filename).replace(/[^\p{L}\p{N}._-]+/gu, "_")}`;
  writeFileSync(path.join(filingDir(f.event_id), fisier), file.data);
  let docs = json<FilingDoc[]>(f.documents, []);
  if (replaces) docs = docs.filter((d) => d.fisier !== replaces);
  docs.push({ nume: name, fisier, generat: false, semnatura: "incarcat" });
  const signedAll = docs.filter((d) => d.generat).length === 0;
  let missing = json<string[]>(f.missing, []).filter((m) => m !== name);
  if (signedAll) missing = missing.filter((m) => !m.startsWith("semnătura"));
  db.prepare("UPDATE filings SET documents = ?, missing = ?, status = CASE WHEN ? = '[]' THEN 'pregatit' ELSE status END, updated_at = datetime('now') WHERE id = ?")
    .run(JSON.stringify(docs), JSON.stringify(missing), JSON.stringify(missing), filingId);
}

// ───────────── Modul demo ─────────────

/**
 * Trimiterea simulată: construim mesajul exact cum ar pleca (MIME, cu atașamente) și îl păstrăm ca .eml, fără să-l
 * trimitem. Apoi instituția „confirmă” cu un număr de înregistrare simulat.
 */
async function simulateSend(f: FilingRow, user: { email: string }): Promise<{ ok: boolean; status: string; message: string }> {
  const db = getDb();
  const docs = json<FilingDoc[]>(f.documents, []).filter((d) => !d.fisier.endsWith(".eml"));
  const transport = nodemailer.createTransport({ streamTransport: true, buffer: true, newline: "unix" });
  const info = await transport.sendMail({
    from: process.env.MAIL_FROM || "HubStage <depuneri@hubstage.demo>",
    to: f.recipient!, cc: user.email, replyTo: user.email, subject: f.subject ?? "Depunere", text: f.body ?? "",
    attachments: docs.map((d) => ({ filename: d.fisier, content: readFileSync(path.join(filingDir(f.event_id), d.fisier)) })),
    headers: { "X-HubStage-Filing": String(f.id), "X-HubStage-Demo": "simulare: mesajul nu a fost trimis" },
  });
  const eml = `${f.obligation}${f.period ? `-${f.period}` : ""}-mesaj.eml`;
  writeFileSync(path.join(filingDir(f.event_id), eml), info.message as Buffer);
  const prefix = f.institution_id?.startsWith("isu") ? "ISU" : f.institution_id?.startsWith("ditl") ? "DITL" : f.institution_id === "ucmr-ada" ? "UCMR" : "CONT";
  const confirmation = f.channel === "contabil" ? `Primit de contabil (simulare)` : `Înregistrat cu nr. ${demoRef(prefix)} (simulare)`;
  docs.push({ nume: `Mesajul către ${f.recipient} (simulare, netrimis)`, fisier: eml, generat: true, semnatura: "niciuna" });
  db.prepare(`UPDATE filings SET status = 'confirmat', sent_at = datetime('now'), message_id = ?, confirmation = ?, simulated = 1, documents = ?, updated_at = datetime('now') WHERE id = ?`)
    .run(info.messageId, confirmation, JSON.stringify(docs), f.id);
  return { ok: true, status: "confirmat", message: `Simulare: mesajul către ${f.recipient} e pregătit (deschide .eml) · ${confirmation}.` };
}

/**
 * Semnătura electronică calificată, simulată: pe fiecare document generat apare un bloc vizibil „SEMNAT ELECTRONIC
 * (SIMULARE)”, cu numele semnatarului și un certificat demo. Fără valoare juridică; în producție, aici intră semnătura
 * calificată la distanță (certSIGN Paperless / Trans Sped), cu codul de pe telefonul reprezentantului.
 */
export async function signDemo(filingId: number, signer: string) {
  const db = getDb();
  const f = db.prepare("SELECT * FROM filings WHERE id = ?").get(filingId) as FilingRow | undefined;
  if (!f) throw new Error("depunerea nu există");
  const dir = filingDir(f.event_id);
  const cert = demoRef("CERT-DEMO");
  const when = new Date().toLocaleString("ro-RO");
  const font = readFileSync(path.resolve("node_modules/dejavu-fonts-ttf/ttf/DejaVuSans.ttf"));
  const docs = json<FilingDoc[]>(f.documents, []);
  for (const d of docs) {
    if (!d.generat || !d.fisier.endsWith(".pdf") || d.semnatura === "simulata") continue;
    const pdf = await PDFDocument.load(readFileSync(path.join(dir, d.fisier)));
    pdf.registerFontkit(fontkit);
    const reg = await pdf.embedFont(font, { subset: true });
    const page = pdf.getPages().at(-1)!;
    const { width } = page.getSize();
    const x = width - 260, y = 60;
    page.drawRectangle({ x, y, width: 210, height: 64, borderColor: rgb(0.48, 0.36, 1), borderWidth: 1.2, color: rgb(0.96, 0.95, 1) });
    page.drawText("SEMNAT ELECTRONIC · SIMULARE", { x: x + 8, y: y + 48, size: 8.5, font: reg, color: rgb(0.35, 0.25, 0.85) });
    page.drawText(signer, { x: x + 8, y: y + 34, size: 9, font: reg });
    page.drawText(`${when} · ${cert}`, { x: x + 8, y: y + 21, size: 7, font: reg, color: rgb(0.4, 0.4, 0.45) });
    page.drawText("demo, fără valoare juridică", { x: x + 8, y: y + 9, size: 7, font: reg, color: rgb(0.4, 0.4, 0.45) });
    pdf.setSubject(`Semnat electronic (simulare) de ${signer}, ${cert}`);
    const signed = d.fisier.replace(/\.pdf$/, "-semnat.pdf");
    writeFileSync(path.join(dir, signed), await pdf.save());
    d.fisier = signed;
    d.nume = `${d.nume} (semnat, simulare)`;
    d.semnatura = "simulata";
  }
  const missing = json<string[]>(f.missing, []).filter((m) => !m.startsWith("semnătura"));
  db.prepare("UPDATE filings SET documents = ?, missing = ?, status = CASE WHEN ? = '[]' AND status = 'lipsa_date' THEN 'pregatit' ELSE status END, updated_at = datetime('now') WHERE id = ?")
    .run(JSON.stringify(docs), JSON.stringify(missing), JSON.stringify(missing), filingId);
}

/** Un document demo în locul celui pe care l-ar aduce organizatorul (ex. scenariul ISU al specialistului). */
export async function demoUpload(filingId: number, name: string) {
  const db = getDb();
  const f = db.prepare("SELECT * FROM filings WHERE id = ?").get(filingId) as FilingRow | undefined;
  if (!f) throw new Error("depunerea nu există");
  const bytes = await renderDoc({
    title: `${name} (DOCUMENT DEMO)`,
    subtitle: "Generat pentru demonstrație. În realitate, îl întocmește și îl semnează un specialist atestat.",
    sections: [{ paragraphs: ["Acest document ține locul documentului real, ca fluxul de depunere să poată fi parcurs cap-coadă în demo."] }],
  });
  attachUpload(filingId, name, { filename: `demo-${name.slice(0, 40).replace(/[^\p{L}\p{N}]+/gu, "-")}.pdf`, data: Buffer.from(bytes) });
}

export const BANKS = ["Banca Transilvania", "BCR", "BRD", "ING Bank", "Raiffeisen Bank", "CEC Bank", "UniCredit Bank", "Revolut"];

/**
 * Plata simulată (inițiere de plată PSD2): organizatorul alege banca, „autorizează” plata, primește referința.
 * Niciun ban nu se mișcă. În producție: un furnizor licențiat de inițiere a plății, cu autorizarea în aplicația băncii.
 */
export function payDemo(filingId: number, bank: string, amount: number, user: { email: string }) {
  const db = getDb();
  if (!BANKS.includes(bank)) throw new Error("bancă necunoscută");
  const reference = demoRef("PLATA");
  db.prepare("INSERT INTO payments (filing_id, bank, amount, beneficiary, reference, status, simulated) VALUES (?, ?, ?, ?, ?, 'executata', 1)")
    .run(filingId, bank, amount, "organizațiile de creatori (beneficiarii din lege)", reference);
  db.prepare("UPDATE filings SET status = 'confirmat', approved_by = COALESCE(approved_by, ?), approved_at = COALESCE(approved_at, datetime('now')), sent_at = datetime('now'), confirmation = ?, simulated = 1, updated_at = datetime('now') WHERE id = ?")
    .run(user.email, `Plată executată prin ${bank}, ref. ${reference} (simulare)`, filingId);
  return reference;
}
