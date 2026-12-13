"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireUser } from "@/server/session";
import { addMoment, removeMoment, setTarget } from "@/server/calc/insights";
import { saveMeta } from "@/server/channels";
import { getEvent, requireEvent } from "@/server/events";
import { metaOf } from "@/server/calc/sales";
import { getDb } from "@/server/db";
import { SHARE_SCOPES } from "@/server/public-link";
import { sendDigest } from "@/server/digest";
import { today } from "@/server/legal/rules";
import { lang, t } from "@/i18n";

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
  await requireEvent(id);
  await run(id, () => setTarget(id, { bilete: num(form.get("bilete")), lei: num(form.get("lei")) }));
}

export async function momentAction(id: string, form: FormData) {
  await requireEvent(id);
  await run(id, () => addMoment(id, { data: String(form.get("data") ?? ""), eticheta: String(form.get("eticheta") ?? "") }));
}

export async function removeMomentAction(id: string, index: number) {
  await requireEvent(id);
  await run(id, () => removeMoment(id, index));
}

// Rapoarte partajate: revocarea tuturor linkurilor și raportul săptămânal pe email.
export async function revokeShareAction(id: string) {
  await requireEvent(id);
  await run(id, () => saveMeta(id, (m) => { m.share_v = (m.share_v ?? 1) + 1; }), "#partajare");
}

export async function weeklyReportAction(id: string, form: FormData) {
  await requireEvent(id);
  const user = await requireUser();
  await run(id, () => {
    const email = String(form.get("email") ?? "").trim().toLowerCase();
    const scope = String(form.get("scope") ?? "bilete");
    const freq: "zilnic" | "luni" = form.get("freq") === "zilnic" ? "zilnic" : "luni";
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw new Error(t("Adresa de email nu e validă.", "That email address isn't valid."));
    if (!(SHARE_SCOPES as readonly string[]).includes(scope)) throw new Error(t("Alege ce vede destinatarul.", "Choose what the recipient sees."));
    const sub = { email, scope, freq, lang: lang() };
    saveMeta(id, (m) => { m.share_emails = [...(m.share_emails ?? []).filter((x) => x.email !== email), sub].slice(-30); });
    // Primul email pleacă pe loc, ca partenerul să știe ce primește; apoi după program.
    const e = getEvent(id)!;
    sendDigest(e, sub, today(), user.email);
  }, "#partajare");
}

export async function sendNowAction(id: string, email: string) {
  await requireEvent(id);
  const user = await requireUser();
  await run(id, () => {
    const e = getEvent(id)!;
    const s = (metaOf(e).share_emails ?? []).find((x) => x.email === email);
    if (!s) throw new Error(t("Adresa nu mai e în listă.", "That address is no longer on the list."));
    sendDigest(e, s, today(), user.email);
  }, "#partajare");
}

export async function removeWeeklyAction(id: string, email: string) {
  await requireEvent(id);
  await run(id, () => saveMeta(id, (m) => { m.share_emails = (m.share_emails ?? []).filter((x) => x.email !== email); }), "#partajare");
}
