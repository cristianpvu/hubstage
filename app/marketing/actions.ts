"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireUser } from "@/server/session";
import { getEvent, ownEvent } from "@/server/events";
import { today } from "@/server/legal/rules";
import { t } from "@/i18n";
import {
  FIELDS, addContact, confirmImport, createLink, deleteSegment, fileToText, filtersFrom, saveSegment, savePixels, segments,
  sendCampaign, setLinkSpend, startImport, describe, type Field, type Filters, type Mapping,
} from "@/server/marketing";

// Acțiunile Marketing (eveniment și organizator). Întoarcerea: la pagina din care a venit formularul (câmpul `back`),
// cu eroarea sau confirmarea în URL.
const backOf = (form: FormData) => {
  const b = String(form.get("back") ?? "");
  return /^\/(evenimente\/[a-z0-9-]+\/marketing|marketing)(\?[^#]*)?$/i.test(b.split("#")[0]) ? b.split("#")[0].split("?")[0] : "/marketing";
};
const num = (v: FormDataEntryValue | null) => { const s = String(v ?? "").trim().replace(/\s/g, "").replace(",", "."); return s === "" ? null : Number(s); };

async function run(form: FormData, f: () => Promise<string | void> | string | void, anchor = "") {
  await requireUser();
  const back = backOf(form);
  let q = "";
  try { const r = await f(); if (r) q = r; } catch (e) { q = `eroare=${encodeURIComponent(e instanceof Error ? e.message : String(e))}`; }
  revalidatePath(back);
  redirect(`${back}${q ? `?${q}` : ""}${anchor}`);
}

export async function uploadAudienceAction(form: FormData) {
  const user = await requireUser();
  await run(form, async () => {
    const eventId = String(form.get("event") ?? "");
    if (!(await ownEvent(eventId))) throw new Error(t("Alege evenimentul la care au cumpărat.", "Choose the event they bought for."));
    const file = form.get("file");
    if (!(file instanceof File) || !file.size) throw new Error(t("Alege fișierul exportat din platformă (CSV sau XLSX).", "Choose the file exported from the platform (CSV or XLSX)."));
    const text = await fileToText(file.name, Buffer.from(await file.arrayBuffer()));
    const platform = String(form.get("platform") ?? "") || null;
    return `import=${startImport(user.id, eventId, platform, file.name, text)}`;
  }, "#import");
}

export async function confirmImportAction(id: number, form: FormData) {
  const user = await requireUser();
  await run(form, () => {
    const mapping: Mapping = {};
    for (const f of Object.keys(FIELDS) as Field[]) {
      const v = String(form.get(`col_${f}`) ?? "");
      if (v !== "") mapping[f] = Number(v);
    }
    const r = confirmImport(id, user.id, mapping);
    return `importat=${encodeURIComponent(t(`${r.noi} contacte noi, ${r.existente} unite cu cele existente, ${r.comenzi} comenzi${r.sarite ? `, ${r.sarite} rânduri sărite` : ""}.`, `${r.noi} new contacts, ${r.existente} matched with existing ones, ${r.comenzi} orders${r.sarite ? `, ${r.sarite} rows skipped` : ""}.`))}`;
  }, "#import");
}

export async function addContactAction(form: FormData) {
  const user = await requireUser();
  await run(form, () => {
    addContact(user.id, {
      email: String(form.get("email") ?? ""), prenume: String(form.get("prenume") ?? ""), nume: String(form.get("nume") ?? ""),
      oras: String(form.get("oras") ?? ""), consent: form.get("consent") === "on", eventId: String(form.get("event") ?? "") || undefined,
    });
    return "importat=" + encodeURIComponent(t("Contact adăugat.", "Contact added."));
  }, "#import");
}

export async function linkAction(form: FormData) {
  const user = await requireUser();
  await run(form, () => {
    createLink(user.id, {
      eventId: String(form.get("event") ?? "") || null, label: String(form.get("label") ?? ""), target: String(form.get("target") ?? ""),
      source: String(form.get("source") ?? ""), medium: String(form.get("medium") ?? ""), campaign: String(form.get("campaign") ?? ""), spend: num(form.get("spend")),
    });
  }, "#linkuri");
}

export async function spendAction(id: number, form: FormData) {
  const user = await requireUser();
  await run(form, () => setLinkSpend(user.id, id, num(form.get("spend"))), "#atribuire");
}

export async function campaignAction(form: FormData) {
  const user = await requireUser();
  await run(form, async () => {
    const eventId = String(form.get("event") ?? "") || null;
    const segId = String(form.get("segment") ?? "");
    const ev = eventId ? await ownEvent(eventId) : undefined;
    // Fără eveniment, opțiunea „” = filtrul curent din pagina de segmente (câmpurile f_*).
    const fromPage = filtersFrom((k) => String(form.get(`f_${k}`) ?? ""));
    let filters: Filters = eventId ? { eveniment: eventId } : fromPage;
    let name = ev ? t(`Cumpărători ${ev.name}`, `${ev.name} buyers`) : Object.keys(fromPage).some((k) => fromPage[k as keyof Filters] != null) ? describe(fromPage, (x) => getEvent(x)?.name ?? x).slice(0, 80) : t("Tot publicul", "Whole audience");
    if (segId === "toti") { filters = {}; name = t("Tot publicul", "Whole audience"); }
    else if (segId === "fara") { filters = { faraEveniment: eventId ?? undefined }; name = ev ? t(`Publicul meu fără bilet la ${ev.name}`, `My audience without a ticket for ${ev.name}`) : name; }
    else if (segId) {
      const s = segments(user.id).find((x) => String(x.id) === segId);
      if (s) { filters = s.filters; name = s.name; }
    }
    const r = sendCampaign(user.id, {
      eventId, subject: String(form.get("subject") ?? ""), body: String(form.get("body") ?? ""), filters, segmentName: name,
      target: String(form.get("target") ?? "") || null, schedule: String(form.get("schedule") ?? "") || null, now: today(),
    });
    return "trimis=" + encodeURIComponent(t(`Campania e gata pentru ${r.recipients} destinatari${r.excluded ? ` (${r.excluded} excluși: fără consimțământ)` : ""}. Descarcă lista (CSV) din tabelul de campanii și trimite-o din programul tău de newsletter.`, `The campaign is ready for ${r.recipients} recipients${r.excluded ? ` (${r.excluded} excluded: no consent)` : ""}. Download the list (CSV) from the campaigns table and send it from your newsletter tool.`));
  }, "#campanii");
}

export async function saveSegmentAction(form: FormData) {
  const user = await requireUser();
  await run(form, () => {
    const f = filtersFrom((k) => String(form.get(k) ?? ""));
    saveSegment(user.id, String(form.get("name") ?? "") || describe(f, (id) => getEvent(id)?.name ?? id).slice(0, 60), f);
  }, "#segmente");
}

export async function deleteSegmentAction(id: number, form: FormData) {
  const user = await requireUser();
  await run(form, () => deleteSegment(user.id, id), "#segmente");
}

export async function pixelsAction(form: FormData) {
  const user = await requireUser();
  await run(form, () => {
    savePixels(user.id, { ga4: String(form.get("ga4") ?? ""), meta: String(form.get("meta") ?? ""), tiktok: String(form.get("tiktok") ?? ""), gads: String(form.get("gads") ?? "") });
    return "pixeli=1";
  }, "#pixeli");
}
