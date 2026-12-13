"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireUser } from "@/server/session";
import { planFilings } from "@/server/filings/plan";
import { approveAndSend, attachUpload, markPaid, markSent } from "@/server/filings/send";
import { t } from "@/i18n";
import { saveOrganization } from "@/server/company";
import { requireEvent, requireChild } from "@/server/events";

const back = (id: string, q = "") => `/evenimente/${id}/depuneri${q}`;

export async function planAction(eventId: string) {
  await requireEvent(eventId);
  const user = await requireUser();
  await planFilings(eventId, user.id);
  revalidatePath(back(eventId));
  redirect(back(eventId));
}

/** Firma: organizatorul dă doar CUI-ul (și, o dată, cine semnează și emailul contabilului); restul vine de la ANAF. */
export async function saveOrgAction(eventId: string, form: FormData) {
  await requireEvent(eventId);
  const user = await requireUser();
  try {
    await saveOrganization(user.id, String(form.get("cui") ?? ""), {
      reprezentant: String(form.get("reprezentant") ?? "").trim() || user.name,
      email_contabil: String(form.get("email_contabil") ?? "").trim() || undefined,
    });
  } catch (e) {
    redirect(back(eventId, `?eroare=${encodeURIComponent(e instanceof Error ? e.message : String(e))}`));
  }
  await planFilings(eventId, user.id);
  redirect(back(eventId, `?mesaj=${encodeURIComponent(t("Datele firmei au fost preluate de la ANAF.", "Company details loaded from ANAF."))}`));
}

export async function approveAction(eventId: string, filingId: number) {
  await requireEvent(eventId);
  requireChild("filing", filingId, eventId);
  const user = await requireUser();
  const r = await approveAndSend(filingId, user);
  revalidatePath(back(eventId));
  redirect(back(eventId, `?${r.ok ? "mesaj" : "eroare"}=${encodeURIComponent(r.message)}`));
}

export async function uploadAction(eventId: string, filingId: number, form: FormData) {
  await requireEvent(eventId);
  requireChild("filing", filingId, eventId);
  await requireUser();
  const file = form.get("file");
  // „nume|||fișier”: varianta semnată a unui document generat îl înlocuiește pe acela la trimitere.
  const [name, replaces] = String(form.get("name") || "Document").split("|||");
  if (!(file instanceof File) || !file.size) redirect(back(eventId, `?eroare=${encodeURIComponent(t("Alege un fișier PDF.", "Choose a PDF file."))}`));
  try {
    attachUpload(filingId, name, { filename: (file as File).name, data: Buffer.from(await (file as File).arrayBuffer()) }, replaces);
  } catch (e) {
    redirect(back(eventId, `?eroare=${encodeURIComponent(e instanceof Error ? e.message : String(e))}`));
  }
  redirect(back(eventId, `?mesaj=${encodeURIComponent(t("Document încărcat.", "Document uploaded."))}`));
}

export async function markSentAction(eventId: string, filingId: number, form: FormData) {
  await requireEvent(eventId);
  requireChild("filing", filingId, eventId);
  const user = await requireUser();
  let q: string;
  try {
    markSent(filingId, user, String(form.get("ref") ?? ""));
    q = `mesaj=${encodeURIComponent(t("Depunerea e marcată trimisă.", "Filing marked as sent."))}`;
  } catch (e) {
    q = `eroare=${encodeURIComponent(e instanceof Error ? e.message : String(e))}`;
  }
  revalidatePath(back(eventId));
  redirect(back(eventId, `?${q}`));
}

export async function markPaidAction(eventId: string, filingId: number, form: FormData) {
  await requireEvent(eventId);
  requireChild("filing", filingId, eventId);
  const user = await requireUser();
  let q: string;
  try {
    markPaid(filingId, String(form.get("bank")), Number(String(form.get("amount") ?? "").replace(",", ".")), String(form.get("ref") ?? ""), user);
    q = `mesaj=${encodeURIComponent(t("Plata e marcată făcută.", "Payment marked as made."))}`;
  } catch (e) {
    q = `eroare=${encodeURIComponent(e instanceof Error ? e.message : String(e))}`;
  }
  revalidatePath(back(eventId));
  redirect(back(eventId, `?${q}`));
}
