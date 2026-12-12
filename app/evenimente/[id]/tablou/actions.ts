"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireUser } from "@/server/session";
import { addMoment, removeMoment, setTarget } from "@/server/calc/insights";

// Ținta și momentele de marketing din Tablou. Erorile se întorc în pagină (?eroare=).
const num = (v: FormDataEntryValue | null) => { const s = String(v ?? "").trim().replace(/\./g, "").replace(",", "."); return s === "" ? null : Number(s); };

async function run(id: string, f: () => void) {
  await requireUser();
  let err: string | undefined;
  try { f(); } catch (e) { err = e instanceof Error ? e.message : String(e); }
  revalidatePath(`/evenimente/${id}`, "layout");
  redirect(`/evenimente/${id}/tablou${err ? `?eroare=${encodeURIComponent(err)}` : ""}#ritm`);
}

export async function targetAction(id: string, form: FormData) {
  await run(id, () => setTarget(id, { bilete: num(form.get("bilete")), lei: num(form.get("lei")) }));
}

export async function momentAction(id: string, form: FormData) {
  await run(id, () => addMoment(id, { data: String(form.get("data") ?? ""), eticheta: String(form.get("eticheta") ?? "") }));
}

export async function removeMomentAction(id: string, index: number) {
  await run(id, () => removeMoment(id, index));
}
