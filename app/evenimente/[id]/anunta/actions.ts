"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireUser } from "@/server/session";
import { getEvent, type EventRow } from "@/server/events";
import { sendAnnouncements } from "@/server/announce";
import { savePublicare, setChannelStatus, setQuota, simulateReplies, type ChannelStatus } from "@/server/publicare";
import { metaOf } from "@/server/calc/sales";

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
  await lansare(id, () => {
    const d = String(form.get("descriere") ?? "").trim().slice(0, 5000);
    const varsta = String(form.get("varsta") ?? "").trim().slice(0, 40);
    const deschidere = String(form.get("deschidere") ?? "").trim().slice(0, 10);
    savePublicare(id, (p) => { p.descriere = d || undefined; p.varsta = varsta || undefined; p.deschidere = deschidere || undefined; });
    return "Descrierea e salvată; o folosim pe toate canalele.";
  });
}

export async function channelStatusAction(id: string, platformId: string, form: FormData) {
  await lansare(id, (e, user) => {
    const status = String(form.get("status") ?? "") as ChannelStatus;
    if (!["ceruta", "configurata", "live", "respinsa"].includes(status)) throw new Error("stadiu necunoscut");
    setChannelStatus(e, user, platformId, status, String(form.get("url") ?? ""), String(form.get("motiv") ?? ""));
    return status === "live" ? "Canalul e live; linkul lui de tracking e în Marketing." : "Stadiul canalului e salvat.";
  });
}

export async function quotaAction(id: string, form: FormData) {
  await lansare(id, () => {
    for (const [k, v] of form.entries()) {
      if (!k.startsWith("cota:")) continue;
      const s = String(v).trim().replace(/\./g, "");
      setQuota(id, k.slice(5), s === "" ? null : Number(s));
    }
    return "Cotele sunt salvate.";
  });
}

export async function moveQuotaAction(id: string, from: string, to: string, tickets: number) {
  await lansare(id, (e) => {
    const canale = (metaOf(e) as { publicare?: { canale?: Record<string, { cota?: number }> } }).publicare?.canale ?? {};
    setQuota(id, from, Math.max(0, (canale[from]?.cota ?? 0) - tickets));
    setQuota(id, to, (canale[to]?.cota ?? 0) + tickets);
    return `Am mutat ${tickets} bilete în cota canalului mai rapid.`;
  });
}

export async function simulateRepliesAction(id: string) {
  await lansare(id, (e, user) => `${simulateReplies(e, user.id)} platforme au confirmat configurarea (simulare).`);
}
