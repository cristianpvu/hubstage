"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireUser } from "@/server/session";
import { getEvent, requireChild, requireEvent } from "@/server/events";
import {
  acceptOffer, addChannel, ownKindName, addManualSales, createRfq, draftCounter, recordOffer, rejectOffer, removeChannel, requestReports, saveChannelTerms,
} from "@/server/channels";

// Acțiunile ecranului Canale. Erorile de validare se întorc în pagină (?eroare=), ca organizatorul să vadă ce lipsește.
const back = (id: string, msg?: string, anchor = "") => redirect(`/evenimente/${id}/canale${msg ? `?eroare=${encodeURIComponent(msg)}` : ""}${anchor}`);
const num = (v: FormDataEntryValue | null) => { const s = String(v ?? "").trim().replace(",", "."); return s === "" ? null : Number(s); };

async function run(id: string, f: () => unknown | Promise<unknown>, anchor = "") {
  let err: string | undefined;
  try { await f(); } catch (e) { err = e instanceof Error ? e.message : String(e); }
  revalidatePath(`/evenimente/${id}`, "layout");
  back(id, err, anchor);
}

export async function addChannelAction(id: string, form: FormData) {
  await requireEvent(id);
  const user = await requireUser();
  const pick = String(form.get("pick") ?? "");
  await run(id, () => pick === "__nou" || pick === "__propriu"
    ? addChannel(id, user.id, pick === "__nou"
      ? { name: String(form.get("name") ?? ""), kind: "platforma" }
      : { name: ownKindName(String(form.get("own") ?? "")), kind: "proprie" })
    : addChannel(id, user.id, { id: pick }), "#canale");
}

export async function removeChannelAction(id: string, platformId: string) {
  await requireEvent(id);
  await requireUser();
  await run(id, () => removeChannel(id, platformId), "#canale");
}

export async function saveTermsAction(id: string, platformId: string, form: FormData) {
  await requireEvent(id);
  await requireUser();
  await run(id, () => saveChannelTerms(id, platformId, { email: String(form.get("email") ?? ""), procent: num(form.get("procent")) }), "#canale");
}

export async function manualSalesAction(id: string, form: FormData) {
  await requireEvent(id);
  const user = await requireUser();
  await run(id, () => addManualSales(id, String(form.get("platform") ?? ""), user, {
    category: String(form.get("category") ?? ""), tickets: Number(form.get("tickets")), price: num(form.get("price")) ?? NaN,
    commission: num(form.get("commission")) ?? 0, date: String(form.get("date") ?? ""),
  }), "#manual");
}

export async function requestReportsAction(id: string, form: FormData) {
  await requireEvent(id);
  const user = await requireUser();
  const e = getEvent(id)!;
  await run(id, () => requestReports(e, user, { from: String(form.get("from") ?? ""), to: String(form.get("to") ?? "") }, user.id), "#mesaje");
}

export async function createRfqAction(id: string, form: FormData) {
  await requireEvent(id);
  const user = await requireUser();
  const e = getEvent(id)!;
  const picked = form.getAll("platforms").map(String);
  const extra = String(form.get("extra") ?? "").split(",").map((s) => s.trim()).filter(Boolean);
  await run(id, () => {
    // platformele scrise de mână intră în catalogul organizatorului (fără să fie adăugate încă la eveniment)
    const added = extra.map((name) => addChannel(id, user.id, { name }));
    return createRfq(e, user, [...picked, ...added], String(form.get("note") ?? ""), user.id);
  }, "#broker");
}

export async function recordOfferAction(id: string, offerId: number, form: FormData) {
  await requireEvent(id);
  requireChild("offer", offerId, id);
  await requireUser();
  const pick = <T extends string>(k: string, ok: readonly T[]) => { const v = String(form.get(k) ?? ""); return (ok as readonly string[]).includes(v) ? (v as T) : null; };
  const yes = (k: string) => { const v = String(form.get(k) ?? ""); return v === "da" ? true : v === "nu" ? false : null; };
  await run(id, () => recordOffer(offerId, {
    commission: num(form.get("commission")) ?? NaN, buyer_fee: num(form.get("buyer_fee")), payout_days: num(form.get("payout_days")), notes: String(form.get("notes") ?? ""),
    payout_mode: pick("payout_mode", ["dupa_eveniment", "saptamanal", "lunar"] as const), fee_payer: pick("fee_payer", ["cumparator", "organizator"] as const),
    rebate_pct: num(form.get("rebate_pct")), advance: num(form.get("advance")), advance_recoup: pick("advance_recoup", ["din_vanzari", "dupa_eveniment"] as const),
    exclusivity_pct: num(form.get("exclusivity_pct")), term_years: num(form.get("term_years")), auto_renew: yes("auto_renew"),
    refund_liability: pick("refund_liability", ["platforma", "organizator", "impartit"] as const), chargeback: pick("chargeback", ["platforma", "organizator", "impartit"] as const),
    data_export: yes("data_export"), segregated: yes("segregated"),
  }), "#broker");
}

export async function counterOfferAction(id: string, offerId: number) {
  await requireEvent(id);
  requireChild("offer", offerId, id);
  const user = await requireUser();
  await run(id, () => draftCounter(offerId, user, user.id), "#broker");
}

export async function acceptOfferAction(id: string, offerId: number) {
  await requireEvent(id);
  requireChild("offer", offerId, id);
  const user = await requireUser();
  await run(id, () => acceptOffer(offerId, user, user.id), "#broker");
}

export async function rejectOfferAction(id: string, offerId: number) {
  await requireEvent(id);
  requireChild("offer", offerId, id);
  await requireUser();
  await run(id, () => rejectOffer(offerId), "#broker");
}
