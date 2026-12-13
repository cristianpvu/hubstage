"use server";

import { requireAdmin as requireUser } from "@/server/session";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { verifyRule, rejectRule } from "@/server/legal/rules";
import { proposeRule } from "@/server/legal/propose";
import { syncSource } from "@/server/legal/sync";
import { ask, type AskResult } from "@/server/legal/ask";
import { t } from "@/i18n";

function backTo(form: FormData): string {
  const back = String(form.get("back") ?? "");
  return /^\/(evenimente\/[\w-]+\/)?surse$/.test(back) ? back : "/surse";
}

function refresh(back: string) {
  revalidatePath("/surse");
  if (back !== "/surse") revalidatePath(back);
}

export async function verifyAction(form: FormData) {
  const user = await requireUser();
  const id = String(form.get("id"));
  const r = verifyRule(id, user.name, {
    quote: String(form.get("quote") ?? ""),
    sourceRef: String(form.get("ref") ?? "") || undefined,
    value: form.get("value") ? JSON.parse(String(form.get("value"))) : undefined,
  });
  const back = backTo(form);
  refresh(back);
  // Un refuz se arată pe pagină, lângă regulă; nu se pierde în tăcere.
  redirect(r.ok ? `${back}#${id}` : `${back}?eroare=${encodeURIComponent(`${id}: ${r.error}`)}#${id}`);
}

export async function rejectAction(form: FormData) {
  const user = await requireUser();
  rejectRule(String(form.get("id")), user.name, String(form.get("reason") || t("respins din Surse", "rejected in Sources")));
  refresh(backTo(form));
}

export async function proposeAction(form: FormData) {
  await requireUser();
  await proposeRule(String(form.get("id")));
  refresh(backTo(form));
}

export async function syncAction(form: FormData) {
  await requireUser();
  await syncSource(String(form.get("id")));
  refresh(backTo(form));
}

export async function askAction(question: string): Promise<AskResult> {
  await requireUser();
  return ask(question);
}

/** Pornește verificarea automată a tuturor regulilor neverificate, în fundal (durează câteva minute). */
export async function autoVerifyAllAction(form: FormData) {
  await requireUser();
  const back = backTo(form);
  const { autoVerifyPending } = await import("@/server/legal/autoverify");
  void autoVerifyPending().then(() => refresh(back));
  redirect(`${back}?verificare=pornita`);
}

/** Pornește ciclul juridic complet în fundal (același ca timerul de pe server): sincronizare cu toate sursele. */
export async function runCycleAction(form: FormData) {
  await requireUser();
  const back = backTo(form);
  const { runCycle } = await import("@/server/legal/cycle");
  void runCycle({ forceSync: true, retryQueued: true }).then(() => refresh(back));
  redirect(`${back}?ciclu=pornit`);
}
