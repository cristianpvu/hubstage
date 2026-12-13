"use server";

import { requireUser } from "@/server/session";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getDb, json, tx } from "@/server/db";
import type { EventMeta, Extraction } from "@/server/calc/sales";
import { extractReport, normName, replacePrevious } from "@/server/ingest/extract";
import { t } from "@/i18n";
import { requireEvent, requireChild } from "@/server/events";

const KIND: Record<string, string> = { pdf: "pdf", xls: "xls", xlsx: "xls", csv: "xls", png: "captura", jpg: "captura", jpeg: "captura", webp: "captura", heic: "captura" };
const MAX = 20 * 1024 * 1024;
// „În coadă” e și starea raportului (vezi reportState), deci textul român rămâne cel de aici.
const QUEUED = { ro: "În coadă pentru citire…", en: "Queued for reading…" };

/**
 * Încarcă rapoarte: fișierul se păstrează în data/uploads/<eveniment>/ și primește un raport „de verificat”.
 * Extragerea rândurilor pornește imediat, în fundal (src/server/ingest/extract.ts); pagina se reîmprospătează
 * cât timp raportul e „pending”. Rândurile intră în calcule doar după confirmare.
 */
export async function uploadReports(eventId: string, form: FormData) {
  await requireEvent(eventId);
  await requireUser();
  const platform = String(form.get("platform") ?? "");
  const link = String(form.get("link") ?? "").trim();
  const files = form.getAll("files").filter((f): f is File => f instanceof File && f.size > 0);
  const db = getDb();
  if (!db.prepare("SELECT 1 FROM platforms WHERE id = ?").get(platform)) throw new Error(t("Alege platforma de pe care vine raportul.", "Choose the platform the report comes from."));
  const pending = (stored?: string): Extraction & { pending: boolean; stored?: string } => ({ pending: true, note: QUEUED.ro, note_en: QUEUED.en, stored });
  const created: number[] = [];
  let last = 0;
  if (link) {
    if (!/^https:\/\//.test(link)) throw new Error(t("Linkul trebuie să înceapă cu https://", "The link must start with https://"));
    last = Number(db.prepare("INSERT INTO sales_reports (event_id, platform_id, source_kind, file_path, extraction) VALUES (?, ?, 'link', ?, ?)").run(eventId, platform, link, JSON.stringify(pending())).lastInsertRowid);
    created.push(last);
  }
  if (files.length) {
    const dir = path.join(process.cwd(), "data", "uploads", eventId.replace(/[^a-z0-9-]/gi, ""));
    await mkdir(dir, { recursive: true });
    for (const f of files) {
      if (f.size > MAX) throw new Error(t(`${f.name} depășește 20 MB.`, `${f.name} is larger than 20 MB.`));
      const ext = f.name.split(".").pop()?.toLowerCase() ?? "";
      const kind = KIND[ext];
      if (!kind) throw new Error(t(`${f.name}: acceptăm PDF, Excel/CSV sau imagini.`, `${f.name}: we accept PDF, Excel/CSV or images.`));
      const safe = f.name.replace(/[^\p{L}\p{N}._-]+/gu, "_").slice(-120);
      const stored = `${Date.now()}-${safe}`;
      await writeFile(path.join(dir, stored), Buffer.from(await f.arrayBuffer()));
      last = Number(db.prepare("INSERT INTO sales_reports (event_id, platform_id, source_kind, file_path, extraction) VALUES (?, ?, ?, ?, ?)").run(eventId, platform, kind, safe, JSON.stringify(pending(stored))).lastInsertRowid);
      created.push(last);
    }
  }
  if (!last) throw new Error(t("Alege un fișier sau lipește un link.", "Choose a file or paste a link."));
  // În fundal, pe rând (puntea / API-ul nu trebuie încărcate cu zece cereri deodată).
  void (async () => { for (const id of created) await extractReport(id); })();
  revalidatePath(`/evenimente/${eventId}`, "layout");
  redirect(`/evenimente/${eventId}/rapoarte`);
}

/** Organizatorul a ales categoria pentru un raport cu o categorie nouă: rândurile intră în vânzări, alegerea se ține minte. */
export async function confirmReport(eventId: string, reportId: number, form: FormData) {
  await requireEvent(eventId);
  requireChild("report", reportId, eventId);
  await requireUser();
  tx((db) => {
    const r = db.prepare("SELECT extraction FROM sales_reports WHERE id = ? AND event_id = ?").get(reportId, eventId) as { extraction: string | null } | undefined;
    if (!r) throw new Error(t("Raportul nu există.", "This report doesn't exist."));
    const ex = json<Extraction>(r.extraction, {});
    let category: string | null = null;
    ex.fields = (ex.fields ?? []).map((f, i) => {
      const choice = form.get(`choice_${i}`);
      if (typeof choice === "string" && f.options?.includes(choice)) {
        category = choice;
        return { ...f, choice, sure: true };
      }
      return { ...f, sure: true };
    });
    const meta = json<EventMeta>((db.prepare("SELECT meta FROM events WHERE id = ?").get(eventId) as { meta: string }).meta, {});
    const cats = (meta.categories ?? []).map((c) => c.name);
    if (category && cats.includes(category)) {
      // Alegerea se ține minte: aceeași categorie din rapoartele următoare se potrivește singură.
      const raw = db.prepare("SELECT DISTINCT category FROM sales_lines WHERE report_id = ? AND uncertain LIKE '%category%'").all(reportId) as { category: string }[];
      const aliases = { ...meta.aliases, ...Object.fromEntries(raw.filter((x) => !cats.includes(x.category)).map((x) => [normName(x.category), category])) };
      db.prepare("UPDATE events SET meta = ? WHERE id = ?").run(JSON.stringify({ ...meta, aliases }), eventId);
      db.prepare("UPDATE sales_lines SET category = ? WHERE report_id = ? AND uncertain LIKE '%category%'").run(category, reportId);
    }
    db.prepare("UPDATE sales_lines SET uncertain = '[]' WHERE report_id = ?").run(reportId);
    db.prepare("UPDATE sales_reports SET status = 'confirmat', extraction = ? WHERE id = ?").run(JSON.stringify(ex), reportId);
    if ((ex as { cumulative?: boolean }).cumulative) replacePrevious(db, reportId);
  });
  revalidatePath(`/evenimente/${eventId}`, "layout");
  redirect(`/evenimente/${eventId}/rapoarte`);
}

/** Raport șters din flux: rămâne în bază ca „respins”, dar rândurile lui nu intră în calcule (care citesc doar rapoartele confirmate). */
export async function rejectReport(eventId: string, reportId: number) {
  await requireEvent(eventId);
  requireChild("report", reportId, eventId);
  await requireUser();
  getDb().prepare("UPDATE sales_reports SET status = 'respins' WHERE id = ? AND event_id = ?").run(reportId, eventId);
  revalidatePath(`/evenimente/${eventId}`, "layout");
  redirect(`/evenimente/${eventId}/rapoarte`);
}

/** Reia extragerea unui raport încă neconfirmat (după o eroare sau dacă worker-ul AI era oprit). */
export async function reextractReport(eventId: string, reportId: number) {
  await requireEvent(eventId);
  requireChild("report", reportId, eventId);
  await requireUser();
  const db = getDb();
  const r = db.prepare("SELECT status, extraction FROM sales_reports WHERE id = ? AND event_id = ?").get(reportId, eventId) as { status: string; extraction: string | null } | undefined;
  if (!r || r.status !== "de_verificat") throw new Error(t("Doar rapoartele de verificat se pot citi din nou.", "Only reports awaiting review can be read again."));
  db.prepare("UPDATE sales_reports SET extraction = ? WHERE id = ?").run(JSON.stringify({ ...json<object>(r.extraction, {}), pending: true, note: QUEUED.ro, note_en: QUEUED.en }), reportId);
  void extractReport(reportId);
  revalidatePath(`/evenimente/${eventId}`, "layout");
  redirect(`/evenimente/${eventId}/rapoarte`);
}
