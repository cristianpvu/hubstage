"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireUser } from "@/server/session";
import { getEvent } from "@/server/events";
import { sendAnnouncements } from "@/server/announce";

// Un singur buton: toate mesajele bifate pleacă deodată (simulat în demo).
export async function announceAction(id: string, form: FormData) {
  const user = await requireUser();
  const e = getEvent(id);
  if (!e) redirect("/evenimente");
  const keys = form.getAll("key").map(String);
  let q = "";
  try {
    const r = sendAnnouncements(e, user, keys.map((key) => ({
      key, include: form.get(`inc:${key}`) === "on", to: String(form.get(`to:${key}`) ?? ""),
      subject: String(form.get(`subj:${key}`) ?? ""), body: String(form.get(`body:${key}`) ?? ""),
      link: String(form.get(`link:${key}`) ?? "") || undefined, cheie: String(form.get(`cheie:${key}`) ?? "") || undefined,
    })));
    q = `?trimise=${r.sent}${r.skipped.length ? `&fara=${encodeURIComponent(r.skipped.join(", "))}` : ""}`;
  } catch (err) {
    q = `?eroare=${encodeURIComponent(err instanceof Error ? err.message : String(err))}`;
  }
  revalidatePath(`/evenimente/${id}`, "layout");
  redirect(`/evenimente/${id}/anunta${q}`);
}
