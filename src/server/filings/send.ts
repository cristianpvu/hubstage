import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import nodemailer from "nodemailer";
import { getDb, json } from "../db.ts";
import { filingDir, type FilingDoc, type FilingRow } from "./plan.ts";
import { t } from "../../i18n.ts";

// Trimiterea unei depuneri, după aprobarea organizatorului. Reguli:
//   - doar depunerile „pregatit” (fără nimic lipsă) se pot aproba și trimite;
//   - destinatarul e cel verificat pe pagina oficială (sau contabilul firmei), niciodată scris de mână aici;
//   - răspunsurile instituției vin la organizator (Reply-To), iar o copie ajunge la el (CC);
//   - fără serviciu de email configurat (SMTP_URL), depunerea rămâne „aprobat”, cu documentele gata de descărcat.
//   - fără email configurat, aprobarea pregătește și mesajul (.eml, cu atașamente), ca organizatorul să-l trimită singur.
// Plățile nu pleacă de aici: pentru canalul „plata” pregătim instrucțiunile, iar organizatorul marchează plata făcută.

export function smtpConfigured(): boolean {
  return Boolean(process.env.SMTP_URL && process.env.MAIL_FROM);
}

export async function approveAndSend(filingId: number, user: { id: number; email: string; name: string }): Promise<{ ok: boolean; status: string; message: string }> {
  const db = getDb();
  const f = db.prepare("SELECT * FROM filings WHERE id = ?").get(filingId) as FilingRow | undefined;
  if (!f) return { ok: false, status: "eroare", message: t("Depunerea nu există.", "Filing not found.") };
  const missing = json<string[]>(f.missing, []);
  if (missing.length) return { ok: false, status: f.status, message: `${t("Lipsește", "Missing")}: ${missing.join("; ")}` };
  if (!["pregatit", "aprobat", "eroare"].includes(f.status)) return { ok: false, status: f.status, message: t("Depunerea a fost deja trimisă.", "This filing has already been sent.") };

  db.prepare("UPDATE filings SET status = 'aprobat', approved_by = ?, approved_at = datetime('now'), error = NULL, updated_at = datetime('now') WHERE id = ?").run(user.email, filingId);
  if (f.channel === "plata") return { ok: true, status: "aprobat", message: t("Aprobat. După ce faci plata, marchează-o aici.", "Approved. Once you've paid, mark it here.") };
  if (!f.recipient) return { ok: false, status: "aprobat", message: t("Destinatarul nu e încă verificat.", "The recipient isn't verified yet.") };
  if (!smtpConfigured()) return prepareMessage(f, user);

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
    return { ok: true, status: "trimis", message: t(`Trimis la ${f.recipient} (copie la ${user.email}).`, `Sent to ${f.recipient} (copy to ${user.email}).`) };
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    db.prepare("UPDATE filings SET status = 'eroare', error = ?, updated_at = datetime('now') WHERE id = ?").run(msg, filingId);
    return { ok: false, status: "eroare", message: t(`Trimiterea a eșuat: ${msg}`, `Sending failed: ${msg}`) };
  }
}

/**
 * Un document al organizatorului (scenariul ISU, planul) sau varianta semnată a unui document generat.
 * Documentul semnat îl înlocuiește pe cel generat la trimitere.
 */
export function attachUpload(filingId: number, name: string, file: { filename: string; data: Buffer }, replaces?: string) {
  const db = getDb();
  const f = db.prepare("SELECT * FROM filings WHERE id = ?").get(filingId) as FilingRow | undefined;
  if (!f) throw new Error(t("Depunerea nu există.", "Filing not found."));
  if (!/\.pdf$/i.test(file.filename)) throw new Error(t("Documentele se depun în PDF.", "Documents must be PDFs."));
  if (file.data.length > 50 * 1024 * 1024) throw new Error(t("Fișierul depășește 50 MB (limita ISU).", "The file is over 50 MB (the ISU limit)."));
  const fisier = `incarcat-${Date.now()}-${path.basename(file.filename).replace(/[^\p{L}\p{N}._-]+/gu, "_")}`;
  writeFileSync(path.join(filingDir(f.event_id), fisier), file.data);
  let docs = json<FilingDoc[]>(f.documents, []);
  if (replaces) docs = docs.filter((d) => d.fisier !== replaces);
  docs.push({ nume: name, fisier, generat: false, semnatura: "incarcat" });
  const signedAll = docs.filter((d) => d.generat).length === 0;
  let missing = json<string[]>(f.missing, []).filter((m) => m !== name);
  if (signedAll) missing = missing.filter((m) => !isSignatureGap(m));
  db.prepare("UPDATE filings SET documents = ?, missing = ?, status = CASE WHEN ? = '[]' THEN 'pregatit' ELSE status END, updated_at = datetime('now') WHERE id = ?")
    .run(JSON.stringify(docs), JSON.stringify(missing), JSON.stringify(missing), filingId);
}

export const isSignatureGap = (m: string) => m.startsWith("semnătura") || m.startsWith("the representative's qualified");

/**
 * Fără serviciu de email: aprobarea pregătește mesajul complet (.eml, cu destinatarul, subiectul și atașamentele), pe
 * care organizatorul îl deschide și îl trimite din emailul lui. Depunerea rămâne „aprobat” până o marchează trimisă.
 */
async function prepareMessage(f: FilingRow, user: { email: string }): Promise<{ ok: boolean; status: string; message: string }> {
  const docs = json<FilingDoc[]>(f.documents, []).filter((d) => !d.fisier.endsWith(".eml"));
  const transport = nodemailer.createTransport({ streamTransport: true, buffer: true, newline: "unix" });
  const info = await transport.sendMail({
    from: user.email, to: f.recipient!, cc: user.email, subject: f.subject ?? "Depunere", text: f.body ?? "",
    attachments: docs.map((d) => ({ filename: d.fisier, content: readFileSync(path.join(filingDir(f.event_id), d.fisier)) })),
    headers: { "X-HubStage-Filing": String(f.id) },
  });
  const eml = `${f.obligation}${f.period ? `-${f.period}` : ""}-mesaj.eml`;
  writeFileSync(path.join(filingDir(f.event_id), eml), info.message as Buffer);
  docs.push({ nume: t(`Mesajul către ${f.recipient}`, `Message to ${f.recipient}`), fisier: eml, generat: true, semnatura: "niciuna" });
  getDb().prepare("UPDATE filings SET documents = ?, updated_at = datetime('now') WHERE id = ?").run(JSON.stringify(docs), f.id);
  return { ok: true, status: "aprobat", message: t(`Aprobat. Mesajul către ${f.recipient} e gata, cu documentele atașate: deschide-l (.eml), trimite-l din emailul tău și apoi marchează-l trimis.`, `Approved. The message to ${f.recipient} is ready with the documents attached: open it (.eml), send it from your email, then mark it sent.`) };
}

/** Organizatorul confirmă că a trimis el mesajul pregătit (din emailul lui) sau l-a depus pe portal. */
export function markSent(filingId: number, user: { email: string }, reference: string) {
  const db = getDb();
  const f = db.prepare("SELECT * FROM filings WHERE id = ?").get(filingId) as FilingRow | undefined;
  if (!f) throw new Error(t("Depunerea nu există.", "Filing not found."));
  if (f.status !== "aprobat") throw new Error(t("Aprobă întâi depunerea.", "Approve the filing first."));
  const ref = reference.trim().slice(0, 80);
  db.prepare("UPDATE filings SET status = 'trimis', sent_at = datetime('now'), confirmation = ?, updated_at = datetime('now') WHERE id = ?")
    .run(ref ? `${t("Nr. înregistrare", "Ref.")} ${ref}` : null, filingId);
}

export const BANKS = ["Banca Transilvania", "BCR", "BRD", "ING Bank", "Raiffeisen Bank", "CEC Bank", "UniCredit Bank", "Revolut"];

/**
 * Plata o face organizatorul, din banca lui; aici o marchează făcută (banca, suma, referința din extras), ca suma să
 * nu mai apară la „de pus deoparte”. HubStage nu mișcă bani.
 */
export function markPaid(filingId: number, bank: string, amount: number, reference: string, user: { email: string }) {
  const db = getDb();
  const f = db.prepare("SELECT * FROM filings WHERE id = ?").get(filingId) as FilingRow | undefined;
  if (!f) throw new Error(t("Depunerea nu există.", "Filing not found."));
  if (!BANKS.includes(bank)) throw new Error(t("Alege banca din listă.", "Choose a bank from the list."));
  if (!(amount > 0)) throw new Error(t("Suma plătită trebuie să fie mai mare ca zero.", "The amount paid must be above zero."));
  const ref = reference.trim().slice(0, 80) || null;
  db.prepare("INSERT INTO payments (filing_id, bank, amount, beneficiary, reference, status, simulated) VALUES (?, ?, ?, ?, ?, 'executata', 0)")
    .run(filingId, bank, amount, f.recipient ?? f.institution_id ?? "", ref);
  db.prepare("UPDATE filings SET status = 'confirmat', approved_by = COALESCE(approved_by, ?), approved_at = COALESCE(approved_at, datetime('now')), sent_at = datetime('now'), confirmation = ?, updated_at = datetime('now') WHERE id = ?")
    .run(user.email, `${t("Plătit prin", "Paid via")} ${bank}${ref ? `, ref. ${ref}` : ""}`, filingId);
}
