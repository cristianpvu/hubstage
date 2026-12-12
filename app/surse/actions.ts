"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { verifyRule, rejectRule } from "@/server/legal/rules";
import { proposeRule } from "@/server/legal/propose";
import { syncSource } from "@/server/legal/sync";
import { ask, type AskResult } from "@/server/legal/ask";

// TODO(auth): până există autentificare, numele verificatorului vine din formular. În producție, din sesiune.

export async function verifyAction(form: FormData) {
  const id = String(form.get("id"));
  const r = verifyRule(id, String(form.get("by") ?? ""), {
    quote: String(form.get("quote") ?? ""),
    sourceRef: String(form.get("ref") ?? "") || undefined,
    value: form.get("value") ? JSON.parse(String(form.get("value"))) : undefined,
  });
  revalidatePath("/surse");
  // Un refuz se arată pe pagină, lângă regulă; nu se pierde în tăcere.
  redirect(r.ok ? `/surse#${id}` : `/surse?eroare=${encodeURIComponent(`${id}: ${r.error}`)}#${id}`);
}

export async function rejectAction(form: FormData) {
  rejectRule(String(form.get("id")), String(form.get("by") || "anonim"), String(form.get("reason") || "respins din Surse"));
  revalidatePath("/surse");
}

export async function proposeAction(form: FormData) {
  await proposeRule(String(form.get("id")));
  revalidatePath("/surse");
}

export async function syncAction(form: FormData) {
  await syncSource(String(form.get("id")));
  revalidatePath("/surse");
}

export async function askAction(question: string): Promise<AskResult> {
  return ask(question);
}
