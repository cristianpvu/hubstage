"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireUser } from "@/server/session";
import { getEvent, requireEvent, type EventRow } from "@/server/events";
import { sendAnnouncements } from "@/server/announce";
import { savePublicare, setChannelStatus, setQuota, type ChannelStatus } from "@/server/publicare";
import { t } from "@/i18n";
import { metaOf } from "@/server/calc/sales";

// Un singur buton: mesajele bifate se salvează în istoric, gata de deschis în email și trimis.
export async function announceAction(id: string, form: FormData) {
  await requireEvent(id);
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
    q = `?gata=${r.sent}${r.skipped.length ? `&fara=${encodeURIComponent(r.skipped.join(", "))}` : ""}#trimise`;
  } catch (err) {
    q = `?eroare=${encodeURIComponent(err instanceof Error ? err.message : String(err))}`;
  }
  revalidatePath(`/evenimente/${id}`, "layout");
  redirect(`/evenimente/${id}/anunta${q}`);
}

// ───────────── Lansare: descriere, stadiul canalelor, cote ─────────────

async function lansare(id: string, f: (e: EventRow, user: { id: number }) => string | void) {
  const user = await requireUser();
  const e = getEvent(id);
  if (!e) redirect("/evenimente");
  let q = "";
  try { const msg = f(e, user); if (msg) q = `?ok=${encodeURIComponent(msg)}`; } catch (err) { q = `?eroare=${encodeURIComponent(err instanceof Error ? err.message : String(err))}`; }
  revalidatePath(`/evenimente/${id}`, "layout");
  redirect(`/evenimente/${id}/anunta${q}#lansare`);
}

export async function descriptionAction(id: string, form: FormData) {
  await requireEvent(id);
  await lansare(id, () => {
    const d = String(form.get("descriere") ?? "").trim().slice(0, 5000);
    const varsta = String(form.get("varsta") ?? "").trim().slice(0, 40);
    const deschidere = String(form.get("deschidere") ?? "").trim().slice(0, 10);
    savePublicare(id, (p) => { p.descriere = d || undefined; p.varsta = varsta || undefined; p.deschidere = deschidere || undefined; });
    return t("Descrierea e salvată; o folosim pe toate canalele.", "Description saved; we use it on every channel.");
  });
}

export async function channelStatusAction(id: string, platformId: string, form: FormData) {
  await requireEvent(id);
  await lansare(id, (e, user) => {
    const status = String(form.get("status") ?? "") as ChannelStatus;
    if (!["ceruta", "configurata", "live", "respinsa"].includes(status)) throw new Error(t("Alege stadiul din listă.", "Choose a status from the list."));
    setChannelStatus(e, user, platformId, status, String(form.get("url") ?? ""), String(form.get("motiv") ?? ""));
    return status === "live" ? t("Canalul e live; linkul lui de tracking e în Marketing.", "The channel is live; its tracking link is in Marketing.") : t("Stadiul canalului e salvat.", "Channel status saved.");
  });
}

export async function quotaAction(id: string, form: FormData) {
  await requireEvent(id);
  await lansare(id, () => {
    for (const [k, v] of form.entries()) {
      if (!k.startsWith("cota:")) continue;
      const s = String(v).trim().replace(/\./g, "");
      setQuota(id, k.slice(5), s === "" ? null : Number(s));
    }
    return t("Cotele sunt salvate.", "Allocations saved.");
  });
}

export async function moveQuotaAction(id: string, from: string, to: string, tickets: number) {
  await requireEvent(id);
  await lansare(id, (e) => {
    const canale = (metaOf(e) as { publicare?: { canale?: Record<string, { cota?: number }> } }).publicare?.canale ?? {};
    setQuota(id, from, Math.max(0, (canale[from]?.cota ?? 0) - tickets));
    setQuota(id, to, (canale[to]?.cota ?? 0) + tickets);
    return t(`Am mutat ${tickets} bilete în cota canalului mai rapid.`, `Moved ${tickets} tickets to the faster channel's allocation.`);
  });
}
