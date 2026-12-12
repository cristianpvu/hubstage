"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireUser } from "@/server/session";
import { planFilings } from "@/server/filings/plan";
import { approveAndSend, attachUpload } from "@/server/filings/send";
import { saveOrganization } from "@/server/company";

const back = (id: string, q = "") => `/evenimente/${id}/depuneri${q}`;

export async function planAction(eventId: string) {
  const user = await requireUser();
  await planFilings(eventId, user.id);
  revalidatePath(back(eventId));
  redirect(back(eventId));
}

/** Firma: organizatorul dă doar CUI-ul (și, o dată, cine semnează și emailul contabilului); restul vine de la ANAF. */
export async function saveOrgAction(eventId: string, form: FormData) {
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
  redirect(back(eventId, "?mesaj=Datele+firmei+au+fost+preluate+de+la+ANAF"));
}

export async function approveAction(eventId: string, filingId: number) {
  const user = await requireUser();
  const r = await approveAndSend(filingId, user);
  revalidatePath(back(eventId));
  redirect(back(eventId, `?${r.ok ? "mesaj" : "eroare"}=${encodeURIComponent(r.message)}`));
}

export async function uploadAction(eventId: string, filingId: number, form: FormData) {
  await requireUser();
  const file = form.get("file");
  // „nume|||fișier”: varianta semnată a unui document generat îl înlocuiește pe acela la trimitere.
  const [name, replaces] = String(form.get("name") || "Document").split("|||");
  if (!(file instanceof File) || !file.size) redirect(back(eventId, "?eroare=Alege+un+fișier+PDF"));
  try {
    attachUpload(filingId, name, { filename: (file as File).name, data: Buffer.from(await (file as File).arrayBuffer()) }, replaces);
  } catch (e) {
    redirect(back(eventId, `?eroare=${encodeURIComponent(e instanceof Error ? e.message : String(e))}`));
  }
  redirect(back(eventId, "?mesaj=Document+încărcat"));
}
