import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import nodemailer from "nodemailer";
import { getDb, json } from "../db.ts";
import { filingDir, type FilingDoc, type FilingRow } from "./plan.ts";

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
  if (f.channel === "plata") return { ok: true, status: "aprobat", message: "Instrucțiunile de plată sunt gata; plata se face din contul firmei." };
  if (!f.recipient) return { ok: false, status: "aprobat", message: "nu există destinatar verificat" };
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
