"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireUser } from "@/server/session";
import { t } from "@/i18n";
import { getDb } from "@/server/db";
import { packFor, prepareJurisdiction } from "@/server/legal/jurisdictions";
import { addEngagement, removeEngagement, setCertificate } from "@/server/calc/artisti-straini";
import { requireEvent, requireChild } from "@/server/events";

// Acțiunile ecranului Internațional. Erorile și rezultatul se întorc în pagină (?eroare= / ?mesaj=).
const back = (id: string, q: Record<string, string | undefined> = {}, anchor = "") => {
  const u = new URLSearchParams(Object.entries(q).filter((x): x is [string, string] => !!x[1]));
  redirect(`/evenimente/${id}/international${u.size ? `?${u}` : ""}${anchor}`);
};

async function run(id: string, f: () => string | void, anchor = "") {
  await requireUser();
  let err: string | undefined, msg: string | undefined;
  try { msg = f() || undefined; } catch (e) { err = e instanceof Error ? e.message : String(e); }
  revalidatePath(`/evenimente/${id}`, "layout");
  back(id, { eroare: err, mesaj: msg }, anchor);
}

export async function setCountryAction(id: string, form: FormData) {
  await requireEvent(id);
  await run(id, () => {
    const cc = String(form.get("country") ?? "RO").toUpperCase();
    if (cc !== "RO" && !packFor(cc)) throw new Error(t("Nu acoperim încă această țară.", "We don't cover this country yet."));
    getDb().prepare("UPDATE events SET country = ? WHERE id = ?").run(cc, id);
  });
}

export async function prepareAction(id: string, cc: string) {
  await requireEvent(id);
  await run(id, () => prepareJurisdiction(cc).reason, "#obligatii");
}

export async function addArtistAction(id: string, form: FormData) {
  await requireEvent(id);
  await run(id, () => addEngagement(id, {
    name: String(form.get("name") ?? ""), country: String(form.get("country") ?? ""), kind: String(form.get("kind") ?? ""),
    fee: Number(String(form.get("fee") ?? "").replace(/\s/g, "").replace(",", ".")), currency: String(form.get("currency") ?? "EUR"),
    cert: form.get("cert") === "on", paidOn: String(form.get("paid_on") ?? "") || null,
  }), "#artisti");
}

export async function removeArtistAction(id: string, artistId: number) {
  await requireEvent(id);
  requireChild("artist", artistId, id);
  await run(id, () => removeEngagement(id, artistId), "#artisti");
}

export async function toggleCertAction(id: string, artistId: number, has: boolean) {
  await requireEvent(id);
  requireChild("artist", artistId, id);
  await run(id, () => setCertificate(id, artistId, has), "#artisti");
}
