"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import { authenticate, createUser } from "@/server/auth";
import { demoMode } from "@/server/demo-mode";
import { endSession, startSession } from "@/server/session";
import { t } from "@/i18n";

export type FormState = { error?: string; values?: { name?: string; email?: string } };

const safeNext = (next: FormDataEntryValue | null) => {
  const n = typeof next === "string" ? next : "";
  return n.startsWith("/") && !n.startsWith("//") && !n.startsWith("/login") && !n.startsWith("/inregistrare") ? n : "/evenimente";
};

const LoginInput = z.object({
  email: z.string().trim().min(1, { error: () => t("Scrie adresa de email.", "Enter your email address.") }),
  password: z.string().min(1, { error: () => t("Scrie parola.", "Enter your password.") }),
});

export async function login(_: FormState, form: FormData): Promise<FormState> {
  const parsed = LoginInput.safeParse({ email: form.get("email"), password: form.get("password") });
  const email = String(form.get("email") ?? "");
  if (!parsed.success) return { error: parsed.error.issues[0].message, values: { email } };
  const user = await authenticate(parsed.data.email, parsed.data.password);
  if (!user) return { error: t("Emailul sau parola nu sunt corecte.", "The email or password is incorrect."), values: { email } };
  await startSession(user.id);
  redirect(safeNext(form.get("next")));
}

const SignupInput = z.object({
  name: z.string().trim().min(2, { error: () => t("Scrie-ți numele.", "Enter your name.") }).max(80, { error: () => t("Numele e prea lung.", "The name is too long.") }),
  email: z.string().trim().pipe(z.email({ error: () => t("Adresa de email nu pare corectă.", "That email address doesn't look right.") })),
  password: z.string()
    .min(8, { error: () => t("Parola trebuie să aibă cel puțin 8 caractere.", "The password needs at least 8 characters.") })
    .max(200, { error: () => t("Parola e prea lungă.", "The password is too long.") }),
});

export async function signup(_: FormState, form: FormData): Promise<FormState> {
  const values = { name: String(form.get("name") ?? ""), email: String(form.get("email") ?? "") };
  const parsed = SignupInput.safeParse({ name: form.get("name"), email: form.get("email"), password: form.get("password") });
  if (!parsed.success) return { error: parsed.error.issues[0].message, values };
  const user = await createUser(parsed.data);
  if (!user) return { error: t("Există deja un cont cu acest email.", "An account with this email already exists."), values };
  await startSession(user.id);
  redirect("/evenimente");
}

export async function logout(): Promise<void> {
  await endSession();
  redirect("/login");
}

/** Contul de test din care se vede demo-ul. HUBSTAGE_DEMO_EMAIL îl schimbă; HUBSTAGE_DEMO=0 oprește intrarea fără parolă. */
/** „Vezi demo”: intră în contul demo (test@hubstage.com), creat cu datele lui dacă nu există încă. */
export async function demoLogin(): Promise<void> {
  if (!demoMode()) redirect("/login");
  const { ensureDemoAccount } = await import("@/server/demo-account");
  const { id } = await ensureDemoAccount();
  await startSession(id);
  redirect("/evenimente");
}
