"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireUser } from "@/server/session";
import { addMoment, removeMoment, setTarget } from "@/server/calc/insights";
import { saveMeta } from "@/server/channels";
import { getEvent } from "@/server/events";
import { metaOf } from "@/server/calc/sales";
import { getDb } from "@/server/db";
import { SHARE_SCOPES, shareToken, type ShareScope } from "@/server/public-link";
import { t } from "@/i18n";

// Ținta și momentele de marketing din Tablou. Erorile se întorc în pagină (?eroare=).
const num = (v: FormDataEntryValue | null) => { const s = String(v ?? "").trim().replace(/\./g, "").replace(",", "."); return s === "" ? null : Number(s); };

async function run(id: string, f: () => void, anchor = "#ritm") {
  await requireUser();
  let err: string | undefined;
  try { f(); } catch (e) { err = e instanceof Error ? e.message : String(e); }
  revalidatePath(`/evenimente/${id}`, "layout");
  redirect(`/evenimente/${id}/tablou${err ? `?eroare=${encodeURIComponent(err)}` : ""}${anchor}`);
}

export async function targetAction(id: string, form: FormData) {
  await run(id, () => setTarget(id, { bilete: num(form.get("bilete")), lei: num(form.get("lei")) }));
}

export async function momentAction(id: string, form: FormData) {
  await run(id, () => addMoment(id, { data: String(form.get("data") ?? ""), eticheta: String(form.get("eticheta") ?? "") }));
}

export async function removeMomentAction(id: string, index: number) {
  await run(id, () => removeMoment(id, index));
}

// Rapoarte partajate: revocarea tuturor linkurilor și raportul săptămânal pe email.
export async function revokeShareAction(id: string) {
  await run(id, () => saveMeta(id, (m) => { m.share_v = (m.share_v ?? 1) + 1; }), "#partajare");
}

export async function weeklyReportAction(id: string, form: FormData) {
  const user = await requireUser();
  await run(id, () => {
    const email = String(form.get("email") ?? "").trim().toLowerCase();
    const scope = String(form.get("scope") ?? "bilete");
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw new Error(t("Adresa de email nu e validă.", "That email address isn't valid."));
    if (!(SHARE_SCOPES as readonly string[]).includes(scope)) throw new Error(t("Alege ce vede destinatarul.", "Choose what the recipient sees."));
    saveMeta(id, (m) => { m.share_emails = [...(m.share_emails ?? []).filter((x) => x.email !== email), { email, scope }].slice(-30); });
    const e = getEvent(id)!;
    const link = `/raport/${id}/${scope}/${shareToken(id, scope as ShareScope, metaOf(e).share_v ?? 1)}`;
    getDb().prepare("INSERT INTO messages (event_id, kind, subject, body, recipients, simulated, created_by) VALUES (?, 'raport_saptamanal', ?, ?, ?, 1, ?)").run(
      id, t(`Raportul săptămânal: ${e.name}`, `Weekly report: ${e.name}`), t(`Bună,\n\nAici e raportul live pentru ${e.name}, actualizat zilnic:\n${link}\n\nÎl primești în fiecare luni.\n`, `Hi,\n\nHere's the live report for ${e.name}, updated daily:\n${link}\n\nYou'll get it every Monday.\n`),
      JSON.stringify([{ nume: email, email }]), user.email,
    );
  }, "#partajare");
}

export async function removeWeeklyAction(id: string, email: string) {
  await run(id, () => saveMeta(id, (m) => { m.share_emails = (m.share_emails ?? []).filter((x) => x.email !== email); }), "#partajare");
}
