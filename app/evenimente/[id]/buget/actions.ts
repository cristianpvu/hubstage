"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireUser } from "@/server/session";
import { addCost, addIncome, removeLine, setDeal, togglePaid } from "@/server/calc/buget";
import { requireEvent } from "@/server/events";

// Bugetul: deal-ul cu artistul, costurile și alte venituri (sponsori, granturi). Erorile se întorc în pagină.
async function run(id: string, f: () => void, anchor = "") {
  await requireUser();
  let err: string | undefined;
  try { f(); } catch (e) { err = e instanceof Error ? e.message : String(e); }
  revalidatePath(`/evenimente/${id}`, "layout");
  redirect(`/evenimente/${id}/buget${err ? `?eroare=${encodeURIComponent(err)}` : ""}${anchor}`);
}
const v = (f: FormData, k: string) => f.get(k);

export async function dealAction(id: string, f: FormData) {
  await requireEvent(id);
  await run(id, () => setDeal(id, { tip: v(f, "tip"), garantie: v(f, "garantie"), procent: v(f, "procent"), avans: v(f, "avans"), artist: v(f, "artist") }), "#deal");
}
export async function costAction(id: string, f: FormData) {
  await requireEvent(id);
  await run(id, () => addCost(id, { categorie: String(v(f, "categorie") ?? ""), nume: String(v(f, "nume") ?? ""), suma: v(f, "suma"), platit: v(f, "platit") === "on" }), "#costuri");
}
export async function incomeAction(id: string, f: FormData) {
  await requireEvent(id);
  await run(id, () => addIncome(id, { nume: String(v(f, "nume") ?? ""), suma: v(f, "suma"), incasat: v(f, "incasat") === "on" }), "#costuri");
}
export async function removeLineAction(id: string, lineId: string) {
  await requireEvent(id);
  await run(id, () => removeLine(id, lineId), "#costuri");
}
export async function togglePaidAction(id: string, lineId: string) {
  await requireEvent(id);
  await run(id, () => togglePaid(id, lineId), "#costuri");
}
