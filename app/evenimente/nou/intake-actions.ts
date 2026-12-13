"use server";

import { requireUser } from "@/server/session";
import { catalog } from "@/server/channels";
import { extractEvent, type Intake } from "@/server/intake";
import { checklistFor, type ChecklistItem } from "@/server/intake-plan";
import type { Attachment } from "@/server/ai";
import { t } from "@/i18n";

// Citirea unui email / brief / afiș / contract în formularul de eveniment nou și checklist-ul adaptat tipului.
const MEDIA: Record<string, Attachment["media_type"]> = { "application/pdf": "application/pdf", "image/png": "image/png", "image/jpeg": "image/jpeg", "image/webp": "image/webp" };

export async function readIntake(form: FormData): Promise<{ ok: true; intake: Intake } | { ok: false; error: string }> {
  const user = await requireUser();
  let text = String(form.get("text") ?? "").slice(0, 40000);
  const files: Attachment[] = [];
  const file = form.get("file");
  if (file && typeof file === "object" && "arrayBuffer" in file && file.size > 0) {
    if (file.size > 12 * 1024 * 1024) return { ok: false, error: t("Fișierul e prea mare (maxim 12 MB).", "The file is too large (12 MB max).") };
    const buf = Buffer.from(await file.arrayBuffer());
    if (/^text\/|csv|json/.test(file.type) || /\.(txt|eml|csv|md)$/i.test(file.name)) text = `${text}\n${buf.toString("utf8")}`.slice(0, 40000);
    else if (MEDIA[file.type]) files.push({ name: file.name, media_type: MEDIA[file.type], data: buf.toString("base64") });
    else return { ok: false, error: t("Tip de fișier necunoscut. Merg PDF, imagini (PNG/JPG/WebP) sau text.", "Unknown file type. PDF, images (PNG/JPG/WebP) or text work.") };
  }
  if (!text.trim() && !files.length) return { ok: false, error: t("Lipește un text sau alege un fișier.", "Paste some text or choose a file.") };
  const plats = catalog(user.id).filter((p) => p.kind === "platforma").map(({ id, name }) => ({ id, name }));
  return { ok: true, intake: await extractEvent(text, plats, files) };
}

export async function previewChecklist(p: { kind: string; outdoor: boolean; free: boolean; country: string; capacity: number | null; platforms: number; own: boolean }): Promise<ChecklistItem[]> {
  await requireUser();
  return checklistFor(p);
}
