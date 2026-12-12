"use server";

import { requireUser } from "@/server/session";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { verifyRule, rejectRule } from "@/server/legal/rules";
import { proposeRule } from "@/server/legal/propose";
import { syncSource } from "@/server/legal/sync";
import { ask, type AskResult } from "@/server/legal/ask";

export async function verifyAction(form: FormData) {
  const user = await requireUser();
  const id = String(form.get("id"));
  const r = verifyRule(id, user.name, {
    quote: String(form.get("quote") ?? ""),
    sourceRef: String(form.get("ref") ?? "") || undefined,
    value: form.get("value") ? JSON.parse(String(form.get("value"))) : undefined,
  });
  revalidatePath("/surse");
  // Un refuz se arată pe pagină, lângă regulă; nu se pierde în tăcere.
  redirect(r.ok ? `/surse#${id}` : `/surse?eroare=${encodeURIComponent(`${id}: ${r.error}`)}#${id}`);
}

export async function rejectAction(form: FormData) {
  const user = await requireUser();
  rejectRule(String(form.get("id")), user.name, String(form.get("reason") || "respins din Surse"));
  revalidatePath("/surse");
}

export async function proposeAction(form: FormData) {
  await requireUser();
  await proposeRule(String(form.get("id")));
  revalidatePath("/surse");
}

export async function syncAction(form: FormData) {
  await requireUser();
  await syncSource(String(form.get("id")));
  revalidatePath("/surse");
}

export async function askAction(question: string): Promise<AskResult> {
  await requireUser();
  return ask(question);
}

/** Pornește verificarea automată a tuturor regulilor neverificate, în fundal (durează câteva minute). */
export async function autoVerifyAllAction() {
  await requireUser();
  const { autoVerifyPending } = await import("@/server/legal/autoverify");
  void autoVerifyPending().then(() => revalidatePath("/surse"));
  redirect("/surse?verificare=pornita");
}
