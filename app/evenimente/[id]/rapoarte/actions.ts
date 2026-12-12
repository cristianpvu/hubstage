"use server";

import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getDb, json, tx } from "@/server/db";
import type { Extraction } from "@/server/calc/sales";

const KIND: Record<string, string> = { pdf: "pdf", xls: "xls", xlsx: "xls", csv: "xls", png: "captura", jpg: "captura", jpeg: "captura", webp: "captura", heic: "captura" };
const MAX = 20 * 1024 * 1024;

/**
 * Încarcă rapoarte: fișierul se păstrează în data/uploads/<eveniment>/ și primește un raport „de verificat”.
 * Extragerea rândurilor (Claude, prin src/server/ai.ts) nu e încă legată: raportul așteaptă, fără rânduri inventate.
 */
export async function uploadReports(eventId: string, form: FormData) {
  const platform = String(form.get("platform") ?? "");
  const link = String(form.get("link") ?? "").trim();
  const files = form.getAll("files").filter((f): f is File => f instanceof File && f.size > 0);
  const db = getDb();
  if (!db.prepare("SELECT 1 FROM platforms WHERE id = ?").get(platform)) throw new Error("Alege platforma de pe care vine raportul.");
  const pending: Extraction & { pending: boolean } = { pending: true, note: "Extragerea automată a rândurilor nu e încă legată. Raportul e păstrat și așteaptă." };
  let last = 0;
  if (link) {
    if (!/^https:\/\//.test(link)) throw new Error("Linkul trebuie să înceapă cu https://");
    last = Number(db.prepare("INSERT INTO sales_reports (event_id, platform_id, source_kind, file_path, extraction) VALUES (?, ?, 'link', ?, ?)").run(eventId, platform, link, JSON.stringify(pending)).lastInsertRowid);
  }
  if (files.length) {
    const dir = path.join(process.cwd(), "data", "uploads", eventId.replace(/[^a-z0-9-]/gi, ""));
    await mkdir(dir, { recursive: true });
    for (const f of files) {
      if (f.size > MAX) throw new Error(`${f.name} depășește 20 MB.`);
      const ext = f.name.split(".").pop()?.toLowerCase() ?? "";
      const kind = KIND[ext];
      if (!kind) throw new Error(`${f.name}: acceptăm PDF, Excel/CSV sau imagini.`);
      const safe = f.name.replace(/[^\p{L}\p{N}._-]+/gu, "_").slice(-120);
      await writeFile(path.join(dir, `${Date.now()}-${safe}`), Buffer.from(await f.arrayBuffer()));
      last = Number(db.prepare("INSERT INTO sales_reports (event_id, platform_id, source_kind, file_path, extraction) VALUES (?, ?, ?, ?, ?)").run(eventId, platform, kind, safe, JSON.stringify(pending)).lastInsertRowid);
    }
  }
  if (!last) throw new Error("Alege un fișier sau lipește un link.");
  revalidatePath(`/evenimente/${eventId}`, "layout");
  redirect(`/evenimente/${eventId}/rapoarte?raport=${last}`);
}

/** Omul a verificat raportul: alegerile pentru câmpurile nesigure se salvează, rândurile devin confirmate. */
export async function confirmReport(eventId: string, reportId: number, form: FormData) {
  tx((db) => {
    const r = db.prepare("SELECT extraction FROM sales_reports WHERE id = ? AND event_id = ?").get(reportId, eventId) as { extraction: string | null } | undefined;
    if (!r) throw new Error("Raportul nu există.");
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
    const cats = (json<{ categories?: { name: string }[] }>((db.prepare("SELECT meta FROM events WHERE id = ?").get(eventId) as { meta: string }).meta, {}).categories ?? []).map((c) => c.name);
    if (category && cats.includes(category)) {
      db.prepare("UPDATE sales_lines SET category = ? WHERE report_id = ? AND uncertain LIKE '%category%'").run(category, reportId);
    }
    db.prepare("UPDATE sales_lines SET uncertain = '[]' WHERE report_id = ?").run(reportId);
    db.prepare("UPDATE sales_reports SET status = 'confirmat', extraction = ? WHERE id = ?").run(JSON.stringify(ex), reportId);
  });
  revalidatePath(`/evenimente/${eventId}`, "layout");
  redirect(`/evenimente/${eventId}/rapoarte`);
}

/** Raport respins: rămâne în istoric, dar rândurile lui nu intră în calcule (care citesc doar rapoartele confirmate). */
export async function rejectReport(eventId: string, reportId: number) {
  getDb().prepare("UPDATE sales_reports SET status = 'respins' WHERE id = ? AND event_id = ?").run(reportId, eventId);
  revalidatePath(`/evenimente/${eventId}`, "layout");
  redirect(`/evenimente/${eventId}/rapoarte`);
}
